### Time so far

5.5 h since the first status label. "Agent runs" is how much of a stage an agent was working; the rest is queueing and waiting.

| Stage | Waits for | Visits | Time | Agent runs |
| --- | --- | --- | --- | --- |
| `status:idea` | agent | 1 | 2 min | 60 s |
| `status:needs-approval` | you | 1 | 4.0 h |  |
| `status:approved` | agent | 1 | 8 min | 5 min |
| `status:needs-dev` | agent | 2 | 50 min | 40 min |
| `status:needs-review` | agent | 2 | 10 min | 4 min |
| `status:reviewed` | pipeline | 1 | 20 min |  |

# Issue lifecycle

1 closed pipeline issues. From the first status label to closing: median 5.5 h, 9 in 10 within 5.5 h.

## Who an issue waits for

| Waiting for | Median per issue | Share of all time |
| --- | --- | --- |
| You (approval, a PR that needs you, a block) | 4.0 h | 73 % |
| Agents (queueing and working) | 70 min | 21 % |
| The pipeline (CI, the approver, the WIP queue) | 20 min | 6 % |

## Time per stage

Visits above 1 are bounces. "Agent runs" is the median time agents ran in that stage; the rest of the stage is queueing and waiting.

| Stage | Issues | Median | 9 in 10 within | Visits per issue | Agent runs |
| --- | --- | --- | --- | --- | --- |
| `status:idea` | 1 | 2 min | 2 min | 1.00 | 60 s |
| `status:needs-approval` | 1 | 4.0 h | 4.0 h | 1.00 |  |
| `status:approved` | 1 | 8 min | 8 min | 1.00 | 5 min |
| `status:needs-dev` | 1 | 50 min | 50 min | 2.00 | 40 min |
| `status:needs-review` | 1 | 10 min | 10 min | 2.00 | 4 min |
| `status:reviewed` | 1 | 20 min | 20 min | 1.00 |  |

## CI

2 finished runs, 1 failed (50 %), 1 re-run.

|  | Median | 9 in 10 within |
| --- | --- | --- |
| From start to result | 11 min | 12 min |

### Time per job (1 passing runs)

The slowest job is how long a run takes. Waiting for a runner: median 20 s, at most 20 s.

| Job | Runs | Median |
| --- | --- | --- |
| e2e (1) | 1 | 9 min |
| checks | 1 | 3 min |

