# Setup Instructions

Use a separate test environment. A local server can still write to a live
Supabase project or call a paid model. See the [setup runbook](setup/RUNBOOK.md)
for configuration and the [release checks](docs/release-checks.md) for tests
that use synthetic data instead.

## Prerequisites

- Node.js 22 and npm for the CI checks
- Python 3.10+ (CI uses 3.11)
- An isolated Supabase environment for integrated testing
- Redis (optional, for caching)

## Backend Setup

1. Navigate to backend directory:
```bash
cd backend
```

2. Create virtual environment:
```bash
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
```

3. Install dependencies:
```bash
pip install -r requirements.txt
```

4. Configure the backend with approved test settings only. Keep local settings
	out of Git. Live provider keys are not needed for the automated tests.

5. Verify the shared test database and [migration prerequisites](setup/RUNBOOK.md#1-choose-and-verify-database-changes).
	The base Hurtle schema alone is not sufficient for both apps.

6. Run backend:
```bash
uvicorn main:app --reload
```

Backend will be available at http://localhost:8000

## Frontend Setup

1. Navigate to frontend directory:
```bash
cd frontend
```

2. Install dependencies:
```bash
npm ci
```

3. Set the [web configuration](setup/RUNBOOK.md#2-verify-configuration-in-the-target-environment)
	for the same test project. For local cross-app testing set Hurtle's backend
	to http://localhost:8000 and ResourceHub link to http://localhost:3001.

4. Run frontend:
```bash
npm run dev -- --port 3000
```

Frontend will be available at http://localhost:3000

For ResourceHub, use a separate terminal in [servicehub-mvp](servicehub-mvp/package.json).
Set `NEXT_PUBLIC_GOAL_PLANNING_URL` to http://localhost:3000 and use the same
test backend and Supabase project. Run `npm ci` and then
`npm run dev -- --port 3001`. Both apps default to port 3000 unless specified.

## Usage

- **Visitor:** With Hurtle running, open <http://localhost:3000/kits/tmu>.
	The guide needs no onboarding, sign-in or AI. See the [student walkthrough](docs/student-path-pilot-2026-12.md).
- **Integrated test:** Start the backend and both web apps. Use a test account
	at <http://localhost:3000> to check onboarding, the plan and the handoff to
	ResourceHub at <http://localhost:3001>.

## Architecture

- **Frontend**: Next.js 14 with TypeScript and Tailwind CSS
- **Backend**: FastAPI with Python
- **Database**: Supabase (PostgreSQL)
- **AI Agents**: 6 specialized agents coordinated by Orchestrator
- **Vector DB**: Supabase pgvector (no external vector DB required)

## Development

- Backend API docs: http://localhost:8000/docs
- Frontend hot-reload: Enabled in dev mode
- Database migrations: follow the [reviewed forward steps](setup/RUNBOOK.md), not a blanket replay.
