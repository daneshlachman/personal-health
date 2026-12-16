# Danesh Health — Project Documentation

## Wat is dit?
Personal health dashboard (PWA) dat data uit Whoop, Garmin en Hevy samenvoegt met AI-powered voedingslogging via Claude. Alleen voor eigen gebruik: geïnstalleerd op iPhone via Safari → "Zet op beginscherm". Een native iOS app (Expo) is gestopt op 2026-10-08 — staat nog in git history (`ios/`, laatste versie in commit `588fc15`).

## Repo structuur
```
danesh-health/
  backend/        Flask REST API (Python) → Azure Container Apps
  frontend/       React + Vite + Tailwind PWA → Azure Static Web Apps
  CLAUDE.md       Dit bestand
```

Deploy: push naar `master` → GitHub Actions (`deploy-backend.yml` / `deploy-frontend.yml`). Backend draait `flask db upgrade` bij container start, dus migraties gaan automatisch mee.

### Azure hosting & kosten
- Backend: Container App `danesh-health-backend` (RG `Danesh-Health`, environment in RG `Tools-Danesh`), 0,25 vCPU / 0,5 GiB, max 1 replica. Sinds 2026-12-14 **overdag aan, 's nachts uit**: KEDA cron-regel 10:00–23:00 (Europe/Amsterdam) houdt 1 replica aan, een http-regel wekt hem daarbuiten (cold start 10–30 s). Gezet door `deploy-backend.yml` met een `az rest` merge patch van `template.scale` (`az containerapp update` houdt maar één scale-regel). Kosten: altijd aan (2–14 dec) bleek ~€6/maand (na de gratis maandbundel van ~8 dagen ~€0,22/dag); overdag aan geschat ~€3. Frontend toont intussen gecachte data (localStorage, 30 dagen, `utils/cache.js`) en een balkje "Waking up server…" als `/health` traag is. Image op **GitHub Container Registry** (`ghcr.io/daneshlachman/health-dashboard-backend`), gepulld met een `read:packages` token (secret `ghcrio-daneshlachman`, gedeeld met westerdokzon).
- Frontend: Static Web App, gratis tier.
- Database: Postgres Flexible B1ms 32 GB in het **gratis 12-maanden-aanbod, verloopt 13 juni 2027** → daarna ~€15/maand. Vóór die datum migreren naar een gratis Postgres (Neon/Supabase) of accepteren.
- `westerdokzon` in RG `Tools-Danesh` is een ander project (min 1 replica, ~€3,70/maand) — niet aanraken.
- Elk uur (06–23u) roept `.github/workflows/scheduled-sync.yml` `POST /api/sync/scheduled` aan (alleen data-sync, geen Claude calls).

---

## Backend (Flask)

**URL productie:** zie Dev setup
**URL lokaal:** `http://localhost:8000`

### Alle API endpoints

#### Weight
| Method | Path | Body / Query | Response |
|--------|------|--------------|----------|
| GET | `/api/weight?days={n}` | — | `[{id, date, weight_kg, source, photo_url, created_at}]` (geen foto's in de lijst) |
| GET | `/api/weight/{id}/photo?v={hash}` | — | de foto als JPEG, eeuwig cachebaar (hash in URL) |
| POST | `/api/weight` | `{weight_kg, date?, photo_data?}` | created entry |
| PUT | `/api/weight/{id}` | `{weight_kg?, date?, photo_data?}` | updated entry |
| DELETE | `/api/weight/{id}` | — | 204 |

#### Nutrition
| Method | Path | Body / Query | Response |
|--------|------|--------------|----------|
| GET | `/api/nutrition?date={YYYY-MM-DD}` | — | `[{id, date, meal_type, description, calories, protein_g, carbs_g, fat_g}]` |
| POST | `/api/nutrition` | `{date, meal_type, description, calories, protein_g, carbs_g, fat_g}` | created entry |
| PUT | `/api/nutrition/{id}` | `{calories?, protein_g?, carbs_g?, fat_g?, description?, meal_type?}` | updated entry (meal_type: lang indrukken + slepen in de app) |
| DELETE | `/api/nutrition/{id}` | — | `{deleted: id}` |
| GET | `/api/nutrition/frequent?meal={meal}` | — | items van de laatste 21 dagen (+ `count`, `meal_count`), deze maaltijd eerst |

#### Creatine
| Method | Path | Body / Query | Response |
|--------|------|--------------|----------|
| GET | `/api/creatine?date={date}` | — | `{date, taken, dose_g, last7: [{date, taken}], streak}` |
| GET | `/api/creatine/history?start=&end=` | — | `{taken: [dates], streak, dose_g}` (kalender op de Creatine-pagina) |
| PUT | `/api/creatine` | `{date, taken}` | zelfde als GET |

Afvinken op het Dashboard (`CreatineBar`); tik op de balk → `CreatineHistory` met 4-wekenkalender (dag tikken = aan/uit). Voeding gelogd via chat of "Log with AI" met "creatin…" in de omschrijving vinkt de dag ook af (`services/creatine.py`). Dosis in Settings (`user_profiles.creatine_dose_g`, standaard 5 g). Chat-context toont per dag "creatine taken".

#### Workouts
| Method | Path | Body / Query | Response |
|--------|------|--------------|----------|
| GET | `/api/workouts?limit={n}` | — | `[{id, date, source, title, duration_minutes, exercises, raw_json}]`, ontdubbeld (Garmin > Hevy > Whoop op overlap) |
| DELETE | `/api/workouts/{id}` | — | zet `hidden` (niet echt verwijderen: sync zou hem terugzetten); verborgen workouts tellen nergens mee |
| GET | `/api/workouts/{id}/route` | — | `{points: [[lat,lon]], metrics: [{t, hr, kmh}]}` |

#### Sync
| Method | Path | Response |
|--------|------|----------|
| POST | `/api/sync/whoop` | status |
| POST | `/api/sync/garmin` | status |
| POST | `/api/sync/hevy` | status |

#### Whoop
| Method | Path | Response |
|--------|------|----------|
| GET | `/api/whoop/status` | `{connected: bool}` |
| GET | `/api/whoop/authorize` | redirect naar Whoop OAuth |
| GET | `/api/whoop/today?date={date}` | `{recovery_score, sleep_score, hrv_ms, resting_hr, respiratory_rate, sleep_duration_hours, sleep_needed_hours, sleep_consistency_pct, sleep_efficiency_pct, sleep_disturbances}` |
| GET | `/api/whoop/history?days={n}` | array van Whoop data objecten |
| POST | `/api/whoop/disconnect` | `{status: "ok"}` |
| GET | `/api/whoop/steps?date={date}` | `{date, steps, avg_30, week: [{date, steps}], samples: [{time, steps}]}` — `samples`: stappenstand van die dag per sync (`whoop_step_samples`, alleen bij wijziging), want Whoop geeft alleen een lopend totaal per cycle |

#### Dashboard / TDEE
| Method | Path | Response |
|--------|------|----------|
| GET | `/api/tdee/today?date={date}` | `{tdee, burned_now, bmr, step_kcal, workout_kcal, consumed, balance, weight_kg}` |
| GET | `/api/calories/history?days={n}` | `[{date, burned, consumed, balance}]` |
| GET | `/api/calories/calibration?days=28` | geschat vs uit gewichtstrend afgeleid verbruik (`ready`, `factor`, …) |

#### Chat
| Method | Path | Body | Response |
|--------|------|------|----------|
| POST | `/api/chat` | `{message, date}` | `{message, nutrition_logged}` |
| GET | `/api/chat/history?date={date}` | — | `[{id, role, content, date, created_at}]` |

#### Food
| Method | Path | Response |
|--------|------|----------|
| GET | `/api/food/search?q={query}` | `[{name, brand, calories_100g, protein_g, carbs_g, fat_g}]` |

#### Profile
| Method | Path | Body | Response |
|--------|------|------|----------|
| GET | `/api/profile` | — | `{height_cm, date_of_birth, gender, avg_daily_steps}` |
| PUT | `/api/profile` | `{height_cm?, date_of_birth?, gender?, avg_daily_steps?}` | updated profile |

### Data modellen
```
WeightLog:    { id, date, weight_kg, source, photo_data (base64 data URL, deferred — nooit in lijsten) }
NutritionLog: { id, date, meal_type, description, calories, protein_g, carbs_g, fat_g }
WhoopData:    { id, date, recovery_score (0-100), sleep_score (0-100), hrv_ms, resting_hr,
                respiratory_rate, sleep_duration_hours, sleep_needed_hours,
                sleep_consistency_pct, sleep_efficiency_pct, sleep_disturbances }
Workout:      { id, date, source (hevy/garmin/whoop), title, duration_minutes, raw_json }
  raw_json Hevy:   { exercises: [{title, sets: [{weight_kg, reps, rpe, type}]}] }
  raw_json Garmin: { distance, averageSpeed, elevationGain, calories, averageHR, maxHR,
                     hrTimeInZone_1-5, geoPolylineDTO: {polyline: [{lat,lon,time,speed,heartRate}]} }
ChatMessage:  { id, role (user/assistant), content, date }
UserProfile:  { height_cm, date_of_birth, gender, avg_daily_steps }
```

### Bekende limitaties backend
- **Hardcoded user ID**: `"00000000-0000-0000-0000-000000000001"` — single-user setup
- **Hardcoded profiel**: height=192cm, DOB=1999-10-03, steps=10000 (in claude.py en profile.py)
- **Garmin scraping**: gebruikt onofficiële garminconnect library, kan breken

---

## Frontend (PWA)

Componenten in `frontend/src/components/`: Dashboard, NutritionLog, WorkoutLog, Chat, WeightHistory, WhoopHistory, CaloriesHistory.

- **Dashboard**: datum nav + kalender, Recovery / Sleep / Steps ringen naast elkaar, calorie kaarten (Burned/Consumed/Balance), mini weight chart, Whoop sync/connect.
- **Dashboard layout**: volgorde en zichtbaarheid van de widgets in Settings (↑/↓, tik = tonen/verbergen), per apparaat in localStorage (`utils/dashboardLayout.js`). Dashboard is een flex-kolom; elke widget zit in `<Widget id>` met CSS `order`. Nieuwe widget: toevoegen aan `WIDGETS` en in `<Widget>` wikkelen.
- **Whoop ring kleuren**: recovery ≥67 groen, ≥34 geel, anders rood. Sleep ≥85 groen, ≥70 blauw, anders rood. Steps ≥10k groen.
- **Getalvelden**: altijd `type="text" inputMode="decimal"` + `toDecimal()` uit `utils/decimal.js`. `type="number"` slikt "86,3" op een NL iPhone.
- **Inputs**: `text-base` (16px) anders zoomt iOS in; `autoComplete="off"`.

## Dev setup
- **Werklaptop**: netwerk blokkeert poort 5432 naar Azure Postgres → lokale backend kan niet. Draai alleen de frontend lokaal tegen de productie-backend: `cd frontend && npm run dev` (vereist `frontend/.env.local` met `VITE_API_BASE_URL=<backend-url>`). Backend-wijzigingen testen = pushen.
- **Backend lokaal** (thuis): `cd backend && .\venv\Scripts\flask --app wsgi run --port 8000 --debug`. Let op: `backend/.env` wijst naar de **productie**-database.
- Backend URL: `https://danesh-health-backend.agreeableground-243793ea.northeurope.azurecontainerapps.io`
- Geen `gh` CLI op de werklaptop; deploy status checken door een live endpoint te pollen.

## Whoop integratie — aandachtspunten
- Refresh tokens zijn single-use: refresh vraagt `scope=offline` en draait onder een row lock (`with_for_update`).
- Sync draait onder `pg_advisory_xact_lock` — gelijktijdige syncs (React StrictMode in dev, 2 gunicorn workers) maakten eerder dubbele rijen. Sync ruimt dubbele dagen/workouts zelf op.
- `POST /api/sync/whoop?days=N` (default 30) om gaten op te vullen.
- Stappen: `step_count` uit `/cycle` (Whoop API sinds 2026-09-23), per cycle (wakker → wakker), gemapt op lokale startdatum. Open issue: lopende dag geeft soms nog `null`.

## Energie / TDEE
Eén berekening in `backend/app/services/energy.py` (Dashboard, calorie-historie en chat-context):
BMR (Mifflin-St Jeor) + TEF (10% BMR) + stappen × 0.028 kcal × gewicht/70 (netto loopkosten) + workout kcal.
- Workout kcal is netto: device-kcal minus (BMR+TEF) per minuut × duur, want rust zit al in BMR. Bij overlap telt Garmin > Hevy (4 kcal/kg/uur) > Whoop (Whoop onderschat krachttraining flink).
- Stappen = Whoop `step_count` minus Garmin workout-stappen (die zitten al in workout kcal).
- Vandaag: BMR+TEF geschaald op tijd van de dag, stappen tot nu toe tellen volledig; dag-schatting (`tdee`) gebruikt ook alleen de stappen tot nu toe (geen aanname voor de rest van de dag).
- Geen Whoop stappen → 14-daags gemiddelde → profiel `avg_daily_steps` → 10.000.
- Volledig gelogde dag (`services/logging_status.py`): gelogd ≥ 60% van het verbruik, of handmatig gezet (`nutrition_day_status`, `GET/PUT /api/nutrition/day-status`). Alleen die dagen tellen mee in gemiddelden, saldo (`balance` is anders `null`), kalenderkleur, kalibratie en chat-context.
- Adaptief: `/api/calories/calibration` (`_calibration`) vergelijkt de ruwe schatting (`burned_raw`/`tdee_raw`) met de gewichtstrend (intake op volledige dagen − helling × 7700). `refresh_tdee_factor()` slaat dat hooguit wekelijks op als `user_profiles.tdee_factor` (begrensd 0,75–1,15; scheduled sync of bij openen van Calories). `day_energy(..., factor)` vermenigvuldigt `tdee`/`burned_now` ermee; uit te zetten in Settings (`adaptive_tdee`).
- Macrodoelen: `GET /api/profile` → `macro_goals` (eiwit standaard 2 g/kg, vet 0,8 g/kg, koolhydraten = rest van `calorie_goal`); aanpasbaar in Settings.
- Voeding met foto: `POST /api/nutrition/log-ai` met optioneel `image` (data URL); tekst-hoeveelheden gaan vóór de foto.

## Claude
- Chat + snelle voedingslog: `claude-sonnet-5-5`, web search `web_search_20260209`, server-side fallback; `pause_turn` wordt doorgezet (`_create_until_done` in `claude.py`). Effort `low` voor voedingslogs (`_is_food_message`, hele woorden), `medium` voor de rest.
- Chat-context (`build_context`): altijd volledig, niet meer afhankelijk van trefwoorden — per dag de laatste 28 dagen (verbruik met opbouw, gegeten + macro's + gelogd-status, saldo, recovery/HRV/slaap, gewicht), gewichtstrend + maandgemiddelden, geschatte intake uit gewicht, workouts met detail. Plus de chatgeschiedenis van die dag (laatste 12 berichten).
- Trainingsadvies: `claude-opus-5-5` (`coach.py`). SDK `anthropic` 1.x.

## Open punten
- Dashboard heeft een hardcoded ReferenceLine op 28 Mar in de weight chart.

---

## Handige context voor nieuwe sessies

### Als je nieuw bent in dit project, lees dit:
1. Backend op Azure, frontend PWA — beide in deze repo, push naar `master` deployt
2. Backend vraagt een **gedeelde API-sleutel** op elk `/api`-request: header `X-API-Key` of `?key=` (voor `<img>`/links). Uitgezonderd: `/api/whoop/callback`, `/health`. Zonder `API_KEY` env staat de check uit.
   - Sleutel staat lokaal in `backend/.env` (`API_KEY=`) en `frontend/.env.local` (`VITE_API_KEY=`), beide gitignored. Productie: GitHub secret `API_KEY` → deploy-workflow zet hem als env var op de Container App (`secret set` mag niet: geen join-rechten op de environment in Tools-Danesh); scheduled sync stuurt hem mee.
   - Productie-API testen: `curl -H "X-API-Key: $(grep API_KEY backend/.env | cut -d= -f2)" <backend-url>/api/...`
   - App: sleutel één keer per apparaat invoeren (localStorage); `installApiKeyFetch()` in `utils/api.js` zet de header op elke API-fetch, `withKey()` voor URL's.
3. API base URL: `frontend/src/utils/api.js` (uit `VITE_API_BASE_URL`)

### Valkuilen
- Garmin scraping kan breken na Garmin update — niet afhankelijk van maken voor core features
- `photo_data` is base64 JPEG string — comprimeer op device voor upload
- Alle datums zijn `YYYY-MM-DD` strings, tijden zijn ISO 8601
- `balance` in TDEE is `consumed - burned` (negatief = deficit = goed voor afvallen)
