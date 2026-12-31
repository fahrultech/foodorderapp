# FoodOrder - Daily Session Plan

**Date:** 2027-01-01 (Friday)
**Sessions:** 5 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 09:14, 14:16, 15:48, 18:13, 19:48
- All start times inside 09:05-19:55, spaced >= 90 minutes (gaps 302/92/145/95), no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-31 (4 sessions: 14:06/16:22/18:05/19:39).
- Each session runs as a one-shot cron job `foodorder-run-2027-01-01-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-31 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
