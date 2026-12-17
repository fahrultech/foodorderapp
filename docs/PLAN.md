# FoodOrder — Daily Session Plan

**Date:** 2026-12-18 (Friday)
**Sessions:** 6 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 09:36, 11:32, 13:26, 15:27, 17:19, 19:20
- All start times inside 09:05-19:55, spaced >= 90 minutes, no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-12 (5 sessions at 09:32/15:17/16:47/18:25/19:55).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-18-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-12 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
