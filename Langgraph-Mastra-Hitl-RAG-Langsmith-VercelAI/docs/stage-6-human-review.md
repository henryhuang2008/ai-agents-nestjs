# Stage 6 human review and durable resume

The NestJS backend initializes LangGraph's PostgreSQL checkpointer in the same development or test database as Prisma. LangGraph manages its checkpoint tables independently of `schema.prisma`. Each investigation uses the persisted `threadId` as its checkpoint key. The graph stores the validated proposal and evidence in a Prisma transaction before entering its `review` interrupt. A backend restart can then resume the same thread.

`POST /investigations` still returns the investigation detail. A successful draft has status `AWAITING_REVIEW` and `proposal.version` set to the exact version to review. The request runs synchronously. Use `GET /investigations/:id` to inspect the proposal and cited evidence before deciding.

Send a reviewer or admin JWT to `POST /investigations/:id/decisions`:

```json
{ "action": "APPROVE", "proposalVersion": 1 }
```

```json
{ "action": "REVISE", "proposalVersion": 1, "comment": "Add a rollback step" }
```

```json
{ "action": "REJECT", "proposalVersion": 1, "comment": "The evidence does not support this change" }
```

Approval resumes the graph, records the reviewer and exact proposal version, and creates one internal remediation task. Revision stores the feedback, requests one new structured DeepSeek draft, publishes the next version, and interrupts for another review. Rejection closes the investigation and creates no task. `GET /remediation-tasks` lists approved tasks with their proposal contents. `GET /investigations/:id/audit-events` lists decision history with reviewer ID, proposal ID and version, comment, and timestamp.

The endpoint returns HTTP 403 for analysts, 400 for invalid input or a missing revise/reject comment, 404 for an unknown investigation, and 409 for a stale, repeated, or competing decision. The decision transaction locks the investigation row. The unique `proposalId` on remediation tasks and proposal-version constraint prevent duplicate approved work. After a failed operation, read the investigation and audit history before retrying; an already accepted decision will return 409. Queued ingestion jobs and graph checkpoints persist independently.

The Stage 6 E2E suite uses a real PostgreSQL checkpointer and database with scripted NVD, inventory, RAG, and DeepSeek providers. It checks an interrupted proposal, approve and one task, revise then another interrupt, reject and zero tasks, stale and concurrent decisions, unauthorized analysts, audit history, and resume after closing and reopening the backend. These tests make no live DeepSeek requests. A manual run needs `DEEPSEEK_API_KEY` and the Bailian settings in `.env`; each initial proposal and each revision can use one DeepSeek request.
