# School Onboarding App (system under test)

A small school portal used as the **target application** for the Agentic QA hackathon. It has a UI, a REST API and a Supabase backend. It intentionally contains a few defects for the QA agent to find.

## What it does

- **Admin** signs in, onboards a school (name, city, student CSV), and views schools and students.
- **Teacher** (non-admin) can sign in and view schools, but must not onboard one.

| Page | Path |
|---|---|
| Sign in | `/login` |
| Dashboard | `/dashboard` |
| Schools list / detail | `/schools`, `/schools/:id` |
| Onboard a school (admin only) | `/onboarding` |

| API | Notes |
|---|---|
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Cookie `sid` or `Authorization: Bearer <token>` |
| `GET /api/schools`, `GET /api/schools/:id` | Any signed-in user |
| `POST /api/schools` | multipart: `schoolName`, `city`, `studentsCsv` |
| `GET /api/logs` | Structured server logs (admin); correlate with the `X-Request-Id` response header |
| `GET /api/openapi.json` | OpenAPI spec for API test generation |
| `POST /api/test-support/reset` | Admin: clears schools and students between runs |
| `GET /healthz` | Health check |

## Logins (test accounts)

| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `Admin@123` |
| Non-admin | `teacher` | `Teacher@123` |

They are created on first start. Override with `SEED_ADMIN_PASSWORD` / `SEED_TEACHER_PASSWORD` (only applies when the user does not exist yet).

## Set up Supabase (once)

1. Open the project's **SQL Editor** (`https://supabase.com/dashboard/project/tenqabdqmafnjwrmnkbe`), paste `supabase/schema.sql`, and run it.
2. Go to **Project Settings → API** and copy the **service_role** key. It stays on the server only.
3. Locally: `cp .env.example .env`, fill in `SUPABASE_SERVICE_KEY`, and export the variables (or run `node --env-file=.env server.js`).

Without `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` the app uses an in-memory store (data is lost on restart); `/healthz` shows which store is active.

## Run

```bash
npm install
npm start      # http://localhost:4000
npm test       # API checks on the in-memory store
```

## Deploy to Render

1. Push this folder to GitHub, then in Render choose **New + → Blueprint** and select the repo (`render.yaml`).
2. When prompted, set `SUPABASE_SERVICE_KEY`. `SUPABASE_URL` and `SESSION_SECRET` are pre-filled.
3. The Render URL is the application URL to enter in the QA portal.

Free Render instances sleep when idle, so the first request can take about a minute. Wake it before a demo.

## Sample data

`sample-data/` holds the CSVs for S1, S3, S4 and S5 (valid, missing column, duplicate IDs, non-CSV, over 1 MB).

| Scenario | Input |
|---|---|
| S1 | `S1_valid_students.csv` |
| S2 | Leave school name and city empty |
| S3 | `S3_missing_grade_column.csv` |
| S4 | `S4_duplicate_student_ids.csv` |
| S5 | `S5_not_a_csv.txt`, `S5_too_large_over_1MB.csv` |
| S6 | Submit the same school name twice |
| S7 | Sign in as `teacher`, open `/onboarding` and call `POST /api/schools` |

## For the QA portal

- **URL:** the deployed URL; **login path:** `/login`
- **Allowed paths:** `/`; **suggested blocked actions:** `Sign out`
- **API spec:** `/api/openapi.json`; **logs:** `/api/logs` with the admin token
