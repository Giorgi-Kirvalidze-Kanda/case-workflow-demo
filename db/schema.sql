CREATE TABLE cases (
  id          uuid PRIMARY KEY,
  revision    integer NOT NULL,
  snapshot    jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE case_events (
  case_id   uuid NOT NULL REFERENCES cases (id),
  revision  integer NOT NULL,
  actor     text NOT NULL,
  message   text NOT NULL,
  at        timestamptz NOT NULL,
  PRIMARY KEY (case_id, revision)
);

CREATE TABLE notifications (
  key        text PRIMARY KEY,
  case_id    uuid NOT NULL REFERENCES cases (id),
  recipient  text NOT NULL,
  message    text NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ON notifications (case_id);
