# FoodOrder — Daily Session Plan

**Date:** 2026-12-19 (Saturday)
**Sessions:** 4 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 12:45, 15:04, 17:55, 19:55
- All start times inside 09:05-19:55, spaced >= 90 minutes, no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-18 (6 sessions at 09:36/11:32/13:26/15:27/17:19/19:20).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-19-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-18 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
