# Case workflow demo

A dental lab case, from submission to shipping, run as one Temporal workflow. Doctors, lab staff and an unreliable order system (LMS) all act on the same case, and the screen shows whose turn it is and what Temporal is doing at that moment.

All data is made up.

## Run it

```bash
docker compose up --build
```

- App: http://localhost:3000
- Temporal UI: http://localhost:8233
- RabbitMQ: http://localhost:15672 (guest / guest)

Tests need Node 22: `npm ci && npm test`. The reminder test skips time, so two weeks pass in a moment.

## Things to try

1. **The LMS is down.** Switch it to "Offline" and approve a design. The order retries until the LMS is back.
2. **The answer gets lost.** Choose "Loses its answer" and approve a design. The LMS is asked twice and creates one order.
3. **The worker stops.** Run `docker compose stop worker` in the middle of a case, then `docker compose start worker`. The case continues where it was.
4. **The doctor doesn't answer.** Leave a design unapproved. Reminders go out every 30 seconds (three days in real life), then the lab is asked to call the clinic.
5. **Cancelling too late.** Run `docker compose stop consumer`, start production in the LMS, then cancel the case. Our side doesn't know about production yet, but the LMS refuses. Start the consumer again and the waiting event arrives.

## How it fits together

```mermaid
flowchart LR
  web[React app] --> api[API]
  api -- start and update --> temporal[Temporal]
  api -- read --> db[(Postgres)]
  temporal <--> worker[Worker]
  worker -- save --> db
  worker -- create or cancel order --> lms[LMS simulator]
  lms -- signed webhook --> api
  api --> queue[[RabbitMQ]]
  queue --> consumer[Consumer]
  consumer -- signal --> temporal
```

Start with [`case-workflow.ts`](apps/worker/src/case-workflow.ts), then its [tests](apps/worker/test/case-workflow.test.ts).

| Folder               | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| `apps/worker`        | The case workflow and its activities                                |
| `apps/api`           | HTTP API and the LMS webhook                                        |
| `apps/consumer`      | Passes LMS events from RabbitMQ to the right workflow               |
| `apps/lms`           | A stand-in for the lab's order system that can be broken on purpose |
| `apps/web`           | The React screen                                                    |
| `packages/contracts` | Types and message names shared by the services                      |

## Decisions

**Updates for people, signals for the LMS.** A doctor approving a design needs an answer right away, including "the lab has already sent version 2", so those actions are workflow updates with validators. LMS events don't need an answer, so they are signals.

**The workflow decides, Postgres is for reading.** Only the workflow changes a case. It saves a numbered copy to Postgres, and an older copy can't overwrite a newer one.

**RabbitMQ only for incoming LMS events.** The webhook stores the event and answers immediately, so a slow consumer or a Temporal restart doesn't lose it. Events for unknown cases go to a dead-letter queue. Temporal handles the steps of the case itself, so there are no other queues.

**Everything can happen twice.** Orders use the case ID as an idempotency key, user actions carry an update ID, and LMS events have a sequence number, so repeated and late ones are ignored.

**The LMS decides whether an order can be cancelled.** Our copy of its status can be a few seconds old, so the workflow asks the LMS instead of trusting it.

**No patient details in Temporal.** Workflow history keeps every input, so it only gets a patient reference and file names.

**No gRPC service of our own.** Temporal already uses gRPC between the server, workers and clients. With one API, another internal protocol would only add work.

## Left out on purpose

Login and per-clinic access, real file uploads, encrypted Temporal payloads, and worker versioning for changing the workflow while cases are open. A real system needs all four. The Temporal server here is the development one, and both it and the LMS simulator forget everything when they restart.
