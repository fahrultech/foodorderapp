# FoodOrder - Daily Session Plan

**Date:** 2026-12-29 (Tuesday)
**Sessions:** 5 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 13:28, 15:17, 16:49, 18:20, 19:50
- All start times inside 09:05-19:55, spaced >= 90 minutes (gaps 109/92/91/90), no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-28 (5 sessions: 11:44/14:13/15:43/17:18/19:15).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-29-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-28 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
