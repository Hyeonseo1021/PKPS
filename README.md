# PKPS

PKPS는 행성·위성에 학습 주제를 정리하고 기록, 복습 일정, 자가 점검을 관리하는 로컬 학습 앱입니다. React/Electron 프런트엔드, FastAPI 백엔드, Neo4j, ChromaDB를 사용합니다.

## 개발 환경 실행 (Windows PowerShell)

1. Docker Desktop, Python 3, Node.js와 npm을 준비합니다.
2. 프로젝트 루트의 `.env`에 Docker Compose가 사용할 `NEO4J_USER`와 `NEO4J_PASSWORD`를 설정합니다. `backend/.env`에도 같은 값을 넣습니다. 환경 파일은 Git에 포함되지 않습니다.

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

AI 미션과 질문 생성에는 LM Studio의 로컬 API 서버가 필요합니다. 기본 주소는 `http://localhost:1234/v1/chat/completions`이며, 모델 이름과 주소는 `backend/.env`의 `LM_MODEL_NAME`, `LM_STUDIO_URL`로 바꿀 수 있습니다. 추론 모델이 출력 토큰을 많이 사용할 경우 `LM_MAX_TOKENS`를 조정할 수 있으며 기본값은 2048입니다. AI 서버가 꺼져 있어도 일반적인 학습 데이터 기능은 사용할 수 있습니다.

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

실행 중인 앱의 API 점검은 `backend/tests/smoke_live_api.py`, LM Studio까지 포함한 AI 흐름 점검은 `backend/tests/smoke_live_ai.py`를 참조하세요. 두 점검은 임시 프로필을 생성하고 완료 후 삭제합니다. 자가 점검 성능 재측정은 `frontend/PERFORMANCE.md`를 참조하세요. 프런트엔드 세부 명령은 `frontend/README.md`에 있습니다.
