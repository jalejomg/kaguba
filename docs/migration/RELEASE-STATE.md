# Hono migration release state

State `COMPLETE`. The approved Stage 2 production release on `main` is `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc`. The approved Stage 1 release was `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f`. The initial baseline was `a85ebcac3295151db3a5ed1c8fa0d75ad062a34c`.

| Gate | Target | Branch | Explicit approval |
|---|---|---|---|
| 1. Backend preview | `kogui-dictionary-preview` | `feature/backend-hono-migration` | Manually approved in the migration conversation for commit `8e3bf7f71e60ea91209479139aef49ccd6e13500`, version `35e66d2c-1142-456a-8d54-662e28a341e1`, deployment `c5071c62-0499-448d-aa31-ebd4cd8561f3` |
| 2. Backend production | `kogui-dictionary` | `main` | Manually approved in the migration conversation for commit `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f`, version `a7244e3d-fcc9-461a-8b81-eb0b1a67d259`, deployment `21abd1e0-ef38-49eb-833a-04f0daf072c2` |
| 3. RPC preview | `kogui-dictionary-preview` | `feature/hono-rpc-integration` | Manually approved in the migration conversation for commit `641eb1d0d6f0ddc2ba96cfb237b38010bee6b3bf`, version `dd2b3a89-eee0-4188-a9fc-747cc599b69e`, deployment `5fa7b4ae-437b-4bb2-b37d-b3910ec23b03` |
| 4. RPC production | `kogui-dictionary` | `main` | Manually approved in the migration conversation for commit `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc`, version `4b7d25d9-6e19-44d9-bda8-075b3f4f06c4`, deployment `419360f2-55a4-49c1-89f9-c8c183d31b4f` |

The [final release report](RELEASE-REPORT.md) consolidates validation, production evidence, performance and development instructions.

Stage 1 records are in [the plan](backend/PLAN.md), [status](backend/STATUS.md) and [validation](backend/VALIDATION.md). Stage 2 records are in [the plan](rpc/PLAN.md), [status](rpc/STATUS.md) and [validation](rpc/VALIDATION.md).
