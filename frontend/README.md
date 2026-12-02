# PKPS 프런트엔드

React, Vite, Electron으로 실행하는 PKPS 학습 화면입니다. 백엔드와 데이터베이스 준비 방법은 [프로젝트 README](../README.md)를 확인하세요.

```powershell
npm ci
npm run dev -- --host 127.0.0.1
```

개발 서버는 `http://127.0.0.1:5173/`에서 열리고 Electron 창도 실행됩니다. API는 `http://localhost:8001/api`를 사용합니다.

```powershell
node --test tests/*.test.mjs
npm run build
npm run lint
```

자가 점검 화면의 성능 측정 방법과 기존 결과는 [PERFORMANCE.md](./PERFORMANCE.md)에 있습니다. 백엔드와 개발 서버를 켠 뒤 `npm run perf:benchmark`로 재측정할 수 있습니다.
