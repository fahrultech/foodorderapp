# FoodOrder - Daily Session Plan

**Date:** 2027-01-02 (Saturday)
**Sessions:** 4 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 11:02, 12:38, 15:38, 18:38
- All start times inside 09:05-19:55, spaced >= 90 minutes (gaps 96/180/180), no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2027-01-01 (5 sessions: 09:14/14:16/15:48/18:13/19:48).
- Each session runs as a one-shot cron job `foodorder-run-2027-01-02-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2027-01-01 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
