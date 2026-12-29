# Deferred topics

Phase 2 cut these digressions from Getting Started (GS). Each entry says where the topic belongs. After Pass C, a review considered them as Diving Deeper candidates.

- **The judging pipeline in detail:** write queue, reserved ids, claims, reports, scoring, live events. Already selected: `diving-deeper/judging-pipeline.md`. GS step 7 only says "watch it live".
- **The sandbox:** nsjail, seccomp, cgroups, yato-init, privilege dropping. Already selected: `diving-deeper/sandbox.md`. GS step 7 mentions verdicts and does not explain their source.
- **Verdict codes and score modes:** the full table, average vs subtask scoring, strict vs lenient comparison. Already selected: `diving-deeper/scoring.md`. GS shows only Q/JUDGING/AC.
- **Slots and variants mechanics:** how the host number selects a variant. Already selected: `diving-deeper/lab-restriction.md` and `diving-deeper/running-contests.md`. GS step 6 states the behavior only.
- **Scoreboard ranking and tie-breaks:** the full comparison order. Already selected: `diving-deeper/running-contests.md`. GS step 8 says "read it", not "how it is ordered".
- **Writing checkers:** testlib conventions, partial credit. Already selected: `diving-deeper/checkers.md`.
- **Judge configuration and fleets:** config keys, toolchain probing, mixed compilers. Already selected: `diving-deeper/judge-machines.md`.
- **Upgrades, backups, troubleshooting.** Already selected: `diving-deeper/operating.md`. GS step 1 says "keep .env.production" without the upgrade story.
- **The trust model:** PROXY_SECRET, X-Forwarded-For, the /rpc gateway. Already selected: `diving-deeper/architecture.md`. GS step 2 uses TRUSTED_PROXIES as a recipe.
- **Statement Markdown details:** attachments in statements, image sizing, sanitization. Already selected: `diving-deeper/authoring-problems.md`.
