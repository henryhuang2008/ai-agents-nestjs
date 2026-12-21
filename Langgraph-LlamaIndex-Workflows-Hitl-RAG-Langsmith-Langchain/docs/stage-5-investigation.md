# Stage 5 investigation agent

`POST /investigations` accepts a JWT and `{ "cveId": "CVE-2021-44228" }`. It runs the graph once and returns the stored investigation. `GET /investigations/:id` returns the status, public and internal evidence, asset findings, deterministic risk, and latest validated proposal. The current request runs synchronously; a returned `AWAITING_REVIEW` status means the proposal is ready for review. Stage 6 adds the durable interrupt and decision flow described in [stage-6-human-review.md](stage-6-human-review.md).

The LangGraph state contains the CVE, public evidence, inventory, internal knowledge, asset findings, risk, proposal, and errors. Public intelligence, inventory, and internal RAG collection run in parallel and join at assessment. The public clients cover NVD details, CISA KEV, FIRST EPSS, and GitHub advisories. LangChain tools expose those clients plus inventory and internal knowledge with validated inputs. Public calls have a 10-second timeout and at most two attempts for transport errors, 429, or 5xx responses. Each result records its URL, fetch time, publication or score date where available, and a found, missing, or error status. Data fetched more than 48 hours ago is treated as stale.

The inventory matcher currently supports numeric dotted versions and comparator ranges such as `>= 2.0.0, < 2.17.1`. It matches package names and ecosystems from GitHub advisories and NVD CPE products. A matching vulnerable version is `CONFIRMED`; a matching package with an unknown version or unsupported range is `POTENTIAL`; a known version outside the range or no matching package is `UNAFFECTED`; missing fresh package intelligence is `UNKNOWN`. Unsupported version formats stay potential rather than being marked safe.

Priority is deterministic:

| Condition | Priority |
| --- | --- |
| No confirmed or potential assets, but unknown exposure | MEDIUM |
| No confirmed, potential, or unknown exposure | LOW |
| Confirmed or potential exposure | MEDIUM |
| Exposure plus CISA KEV, CVSS ≥ 9, or EPSS ≥ 0.5 | HIGH |
| Confirmed high or critical production asset, CISA KEV, and CVSS ≥ 9 or EPSS ≥ 0.5 | CRITICAL |

The graph makes one DeepSeek structured-output request for the initial proposal and one for each requested revision. It skips the initial request if inventory is unavailable or no fresh public/internal evidence is available. A draft is accepted only when its CVE and priority match the deterministic assessment, its asset IDs are confirmed or potential findings, and its citations refer to fresh public evidence or retrieved chunks. Invalid drafts fail the investigation without an automatic model retry. The proposal, evidence, and findings are persisted in PostgreSQL.

Run `npm run graph:diagram --workspace @copilot/backend` after a build to print a Mermaid diagram of the compiled graph. The graph is assembled with NestJS providers, so it is not exposed as a standalone LangGraph Studio module. The diagram command makes no public or model requests.

Fixture tests cover public source shapes and failures, package matching, stale data, risk priorities, missing evidence, model gating, citation validation, a complete scripted DeepSeek graph run, and REST persistence. Stage 5 verification made zero live DeepSeek requests.
