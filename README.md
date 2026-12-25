# PKPS

PKPS는 행성·위성에 학습 주제를 정리하고 기록, 복습 일정, 자가 점검을 관리하는 로컬 학습 앱입니다. React/Electron 프런트엔드, FastAPI 백엔드, Neo4j를 사용합니다.

## 개발 환경 실행 (Windows PowerShell)

평소에는 프로젝트 루트의 `run-app.bat`을 더블클릭합니다. Docker Desktop이 꺼져 있으면 켜고, LM Studio의 `lms` 명령이 설치돼 있으면 LM Studio 서버도 켭니다. `create-shortcut.ps1`을 한 번 실행하면(오른쪽 클릭 > PowerShell에서 실행) 바탕화면에 같은 일을 하는 PKPS 바로가기가 생깁니다. 데이터베이스, 백엔드, 앱만 띄워서 빠릅니다. 앱이 이미 켜져 있으면 건드리지 않고 그대로 둡니다(쓰던 글이 닫히지 않습니다). `requirements.txt`나 `package-lock.json`이 바뀌었으면(예: 새 코드를 받은 뒤) 필요한 패키지를 먼저 설치합니다. 코드를 바꾼 뒤 테스트까지 돌리고 새로 띄우려면 `start-dev.bat`을 쓰세요. 백엔드가 뜨지 않으면 창에 `BACKEND_HEALTH=failed`가 나옵니다(8001 포트를 다른 프로그램이 쓰는지 확인).

`start-dev.bat`은 데이터베이스 시작, 백엔드 패키지 설치, 테스트·빌드·린트, 백엔드와 앱 실행을 순서대로 하고 결과를 `logs` 폴더에 남깁니다. 이전에 켜둔 백엔드(8001)와 Vite(5173)는 먼저 종료합니다. 아래는 같은 과정을 손으로 하는 방법입니다.

1. Docker Desktop, Python 3, Node.js와 npm을 준비합니다.
2. 프로젝트 루트의 `.env`에 Docker Compose가 사용할 `NEO4J_USER`와 `NEO4J_PASSWORD`를 설정합니다. `start-dev.bat`은 처음 실행할 때 지금 쓰는 Neo4j 버전을 `NEO4J_VERSION`으로 적어 이미지를 고정합니다. `backend/.env`에도 같은 값을 넣습니다. 환경 파일은 Git에 포함되지 않습니다.

   ```dotenv
   NEO4J_USER=neo4j
   NEO4J_PASSWORD=<로컬에서 정한 비밀번호>
   ```

3. 프로젝트 루트에서 데이터베이스를 시작합니다.

   ```powershell
   docker compose up -d
   docker compose ps
   ```

4. 별도 PowerShell에서 백엔드를 시작합니다.

   ```powershell
   cd backend
   py -3 -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
   ```

5. 또 다른 PowerShell에서 프런트엔드를 시작합니다.

   ```powershell
   cd frontend
   npm ci
   npm run dev -- --host 127.0.0.1
   ```

   Vite가 Electron 개발 창을 실행합니다. 브라우저에서도 `http://127.0.0.1:5173/`에 접속할 수 있습니다. 백엔드 상태는 `http://127.0.0.1:8001/health`에서 확인합니다.

AI 미션과 질문 생성에는 LM Studio의 로컬 API 서버가 필요합니다. 기본 주소는 `http://localhost:1234/v1/chat/completions`이며, 모델 이름과 주소는 `backend/.env`의 `LM_MODEL_NAME`, `LM_STUDIO_URL`로 바꿀 수 있습니다. 추론 모델이 출력 토큰을 많이 사용할 경우 `LM_MAX_TOKENS`를 조정할 수 있으며 기본값은 2048입니다. 답을 기다리는 시간은 `LM_TIMEOUT`(초, 기본 150)입니다. AI 서버가 꺼져 있어도 일반적인 학습 데이터 기능은 사용할 수 있습니다.

다른 프로그램과 모델을 나눠 쓰면 컨텍스트가 가득 차 AI 기능이 실패할 수 있습니다. `backend/.env`에 `LM_MODEL_NAME=pkps`를 넣으면 `run-app.bat`과 `start-dev.bat`이 `google/gemma-4-e2b`를 PKPS 전용(`pkps`, 컨텍스트 8192, 동시 요청 1개)으로 따로 올립니다. 그래픽 메모리를 차지하지 않도록 CPU에서 돌며 메모리를 약 4GB 씁니다. 모델을 올리지 못하면 실행 창에 이유가 나옵니다.

긴 기록은 앞부분만 AI에 보냅니다(기록 4,500자, 답 2,000자). 로컬 모델의 컨텍스트 8192에 맞춘 값이며, 컨텍스트가 더 큰 모델이나 Claude API를 쓰면 `backend/.env`의 `AI_NOTE_CHARS`, `AI_ANSWER_CHARS`로 늘릴 수 있습니다.

### 외계인 전화 음성 (말로 답하기)

외계인과의 전화에서 마이크로 답하면 백엔드가 로컬 Whisper(faster-whisper)로 받아씁니다. `requirements.txt`를 다시 설치하면 함께 설치되고, 처음 받아쓸 때 모델(기본 `small`, 약 500MB)을 Hugging Face에서 한 번 내려받습니다. `backend/.env`의 `WHISPER_MODEL`(예: `base`, `medium`, `large-v3`), `WHISPER_DEVICE`(`auto`, `cpu`, `cuda`), `WHISPER_COMPUTE_TYPE`으로 바꿀 수 있습니다. 외계인 목소리는 Windows에 설치된 음성을 사용하므로, 외국어 행성은 Windows 설정 > 시간 및 언어 > 음성에서 해당 언어 음성을 추가해야 자연스럽게 들립니다.

행성마다 학습 언어를 정할 수 있습니다. 외계인은 그 언어로 질문하고 받아쓰며, 한국어가 아닌 행성에서는 피드백에 표현 교정이 함께 붙습니다. 언어를 정하지 않은 기존 행성은 한국어로 동작합니다.

### Claude API 쓰기 (선택)

`backend/.env`에 아래를 넣으면 AI 기능이 LM Studio 대신 Claude API를 씁니다. 채점만 Claude로 보내려면 `LLM_PROVIDER`는 그대로 두고 `LLM_GRADING_PROVIDER=claude`만 넣습니다. 뜻 검색용 임베딩은 계속 LM Studio를 씁니다. 지금 무엇이 연결돼 있는지는 설정 화면의 "연결 상태"에서 볼 수 있습니다.

```dotenv
LLM_PROVIDER=claude
ANTHROPIC_API_KEY=<Claude Console에서 만든 키>
CLAUDE_MODEL=claude-sonnet-5-5
```

### 백업

설정 화면의 "백업 파일 받기"는 모든 프로필의 행성, 기록, 용어장, 학습 기록과 노트 이미지를 zip 하나로 내려받습니다. "백업에서 되살리기"는 그 파일의 프로필을 되돌리며, 되살리기 전 상태를 먼저 `backend/data/backups`에 저장합니다. 백엔드는 실행 중 하루 한 번 같은 폴더에 자동 백업을 만들고 최근 14개를 남깁니다(`backend/.env`의 `BACKUP_DIR`, `BACKUP_KEEP`, 0이면 끔). 이 폴더를 OneDrive 같은 다른 위치로 바꾸면 컴퓨터가 고장 나도 남습니다. 기본 위치는 데이터베이스와 같은 디스크이므로, 디스크가 고장 나면 함께 사라집니다. 프로필이 하나도 없을 때는 자동 백업을 만들지 않습니다(빈 백업이 쓸 만한 백업을 밀어내지 않도록).

### 자료에서 기록 만들기

기록장의 "PDF·웹·글에서 기록 만들기"는 PDF(논문·강의 자료), TXT/MD 파일, 웹 주소, 붙여 넣은 글을 읽어 AI가 학습 카드로 나눕니다. 긴 자료는 약 6,000자씩 최대 4부분으로 나눠 부분마다 카드 1~3개를 만들고, 저장하기 전에 카드를 보여 주므로 고른 것만 저장합니다(제목 수정 가능). 웹 주소는 공개 인터넷 주소만 읽습니다(이 컴퓨터·내부망 주소는 막음).

### 복습 알림

설정 화면의 "복습 알림"을 켜면 Windows 예약 작업(`PKPS Review Reminder`)이 매일 정한 시각에 오늘 복습할 기록·용어 수를 알림으로 띄웁니다. 백엔드가 실행되는 동안 10분마다, 그리고 끌 때 날짜별 복습 수를 `backend/data/review-due.json`에 적어 두고, 알림은 이 파일만 읽으므로(`reminder.vbs` → `reminder.ps1`) 앱과 Docker가 꺼져 있어도 옵니다. 복습할 것이 없으면 알림을 띄우지 않고(2주 안의 시험이 사흘 이내로 다가오면 띄움), 오늘 아직 공부하지 않았으면 연속 학습일도, 2주 안에 시험이 있으면 가장 가까운 시험의 D-day도 알려 줍니다. 알림은 Windows PowerShell 이름으로 표시되며, 누르면 `run-app.bat`으로 PKPS를 켭니다.

## 확인 명령

```powershell
cd backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -p 'test_*.py'
```

```powershell
cd frontend
node --test tests/*.test.mjs
npm run build
```

실행 중인 앱의 API 점검은 `backend/tests/smoke_live_api.py`, LM Studio까지 포함한 AI 흐름 점검은 `backend/tests/smoke_live_ai.py`를 참조하세요. 새 기능(시간 캡슐·실전 문제·우주 라디오·외계인 성격·기억·훈련 로봇·행성 직렬·표·훈장) 점검은 앱을 켠 상태에서 `test-new-features.bat`(결과 `logs\feature-test.log`, AI가 만든 단계·문장·질문도 기록). 두 점검은 임시 프로필을 생성하고 완료 후 삭제합니다. 자가 점검 성능 재측정은 `frontend/PERFORMANCE.md`를 참조하세요. 프런트엔드 세부 명령은 `frontend/README.md`에 있습니다.
