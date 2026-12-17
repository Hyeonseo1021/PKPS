import { useState } from 'react';
import { API_BASE } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { needsKoreanMeaning } from '../utils/languages';

/** "한국어 뜻" for text in a study language (a question, or an answer in practice); shows nothing for Korean text.
 *  Give it a `key` of the text so a new question starts folded again. */
export const KoreanMeaning = ({ text, className = '' }: { text: string; className?: string }) => {
  const [state, setState] = useState<'closed' | 'loading' | 'open' | 'error'>('closed');
  const [korean, setKorean] = useState('');
  const [error, setError] = useState('');
  if (!needsKoreanMeaning(text)) return null;

  const toggle = async () => {
    if (state === 'open') { setState('closed'); return; }
    if (korean) { setState('open'); return; }
    setState('loading');
    try {
      const res = await fetch(`${API_BASE}/practice/translate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      });
      const data = await readApiResponse<{ korean: string }>(res, '뜻을 가져오지 못했습니다.');
      setKorean(data.korean);
      setState('open');
    } catch (cause) {
      setError(requestErrorMessage(cause, '뜻을 가져오지 못했습니다. AI 서버 연결을 확인해 주세요.'));
      setState('error');
    }
  };

  return (
    <div className={className}>
      <button type="button" onClick={() => void toggle()} disabled={state === 'loading'}
        className="rounded-full border border-white/15 px-4 py-1.5 text-sm text-white/78 transition-colors hover:border-hologram-cyan/50 hover:text-hologram-cyan disabled:opacity-50">
        {state === 'loading' ? '뜻 찾는 중…' : state === 'open' ? '한국어 뜻 접기' : '한국어 뜻'}
      </button>
      {state === 'open' && <p className="mt-3 whitespace-pre-line text-lg leading-relaxed text-white/85">{korean}</p>}
      {state === 'error' && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
};
