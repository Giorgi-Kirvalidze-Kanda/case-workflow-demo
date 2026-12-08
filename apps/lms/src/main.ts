import { createHmac, randomUUID } from 'node:crypto';

import express from 'express';

import type { LmsEvent } from '@demo/contracts';

/**
 * Stands in for the lab's existing order system. It can be switched off, or made to save an
 * order and drop the connection before answering, which is how duplicate orders happen.
 */
type Mode = 'online' | 'offline' | 'drops_responses';

interface Order {
  orderId: string;
  caseId: string;
  appliance: string;
  status: 'queued' | LmsEvent['status'];
  sequence: number;
  requests: number;
}

const webhookUrl = process.env.WEBHOOK_URL ?? 'http://localhost:3000/webhooks/lms';
const webhookSecret = process.env.LMS_WEBHOOK_SECRET ?? 'local-demo-secret';

const orders = new Map<string, Order>();
const orderIdByKey = new Map<string, string>();
let mode: Mode = 'online';
let nextOrderNumber = 5001;

const app = express();
app.use(express.json());
app.use((_req, res, next) => {
  res.set({ 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' });
  next();
});
app.options('/{*path}', (_req, res) => void res.sendStatus(204));

// Controls for the demo screen
app.get('/simulator', (_req, res) => void res.json({ mode, orders: [...orders.values()] }));
app.post('/simulator/mode', (req, res) => {
  const requested = req.body?.mode;
  if (!['online', 'offline', 'drops_responses'].includes(requested))
    return void res.status(400).send('Unknown mode');
  mode = requested;
  res.json({ mode });
});
app.post('/simulator/orders/:orderId/:step', (req, res) => {
  const order = orders.get(req.params.orderId);
  const step = req.params.step;
  if (order?.status === 'queued' && step === 'start') changeStatus(order, 'in_production');
  else if (order?.status === 'in_production' && step === 'ship') changeStatus(order, 'shipped');
  else return void res.status(409).send('The order is not ready for this step');
  res.json(order);
});

// The API our worker calls
app.use('/orders', (_req, res, next) => {
  if (mode === 'offline') res.status(503).send('LMS is offline');
  else next();
});
app.post('/orders', (req, res) => {
  const key = req.get('idempotency-key');
  if (!key || !req.body?.caseId) return void res.status(400).send('idempotency-key and caseId are required');

  const existing = orders.get(orderIdByKey.get(key) ?? '');
  if (existing) {
    existing.requests += 1;
    return void res.json({ orderId: existing.orderId });
  }

  const order: Order = {
    orderId: `LMS-${nextOrderNumber++}`,
    caseId: req.body.caseId,
    appliance: req.body.appliance,
    status: 'queued',
    sequence: 0,
    requests: 1,
  };
  orders.set(order.orderId, order);
  orderIdByKey.set(key, order.orderId);

  if (mode === 'drops_responses') return void req.socket.destroy();
  res.status(201).json({ orderId: order.orderId });
});
app.post('/orders/:orderId/cancel', (req, res) => {
  const order = orders.get(req.params.orderId);
  if (!order) return void res.status(404).send('Order not found');
  if (order.status === 'queued') changeStatus(order, 'cancelled');
  if (order.status !== 'cancelled') return void res.status(409).send('Production has already started');
  res.json({ orderId: order.orderId });
});

function changeStatus(order: Order, status: LmsEvent['status']) {
  order.status = status;
  order.sequence += 1;
  const event: LmsEvent = {
    eventId: randomUUID(),
    caseId: order.caseId,
    orderId: order.orderId,
    sequence: order.sequence,
    status,
    ...(status === 'shipped' && { trackingNumber: `TRK-${order.orderId.slice(4)}` }),
  };
  // Real webhooks sometimes arrive twice, so this simulator always sends them twice.
  void deliver(event).then(() => deliver(event));
}

async function deliver(event: LmsEvent) {
  const body = JSON.stringify(event);
  const signature = createHmac('sha256', webhookSecret).update(body).digest('hex');
  for (let attempt = 1; attempt <= 10; attempt++) {
    const delivered = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lms-signature': signature },
      body,
      signal: AbortSignal.timeout(5_000),
    }).then(
      (response) => response.ok,
      () => false,
    );
    if (delivered) return;
    await new Promise((resolve) => setTimeout(resolve, attempt * 1_000));
  }
  console.error(`Gave up on webhook ${event.eventId}`);
}

app.listen(4000, () => console.log('LMS simulator on http://localhost:4000'));
