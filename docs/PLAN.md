# FoodOrder — Daily Session Plan

**Date:** 2026-12-12 (Saturday)
**Sessions:** 5 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 09:32, 15:17, 16:47, 18:25, 19:55
- All start times inside 09:05-19:55, spaced >= 90 minutes, no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-11 (5 sessions at 10:05/11:58/14:02/16:03/19:52).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-12-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-10 and 2026-12-11 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
