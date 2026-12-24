import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { searchGuide, type GuideAction } from '../utils/featureGuide';

/** Every feature, where it is, and a button for the ones that open from anywhere. */
export const FeatureGuide = ({ onClose }: { onClose: () => void }) => {
  const [query, setQuery] = useState('');
  const store = useAppStore;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const open = (action: GuideAction) => {
    onClose();
    const s = store.getState();
    if (action === 'search') s.setSearchOpen(true);
    else if (action === 'focus') s.setFocusOpen(true);
    else if (action === 'radio') s.setRadioOpen(true);
    else if (action === 'timelapse') s.setTimelapseOpen(true);
    else if (action === 'badges') s.setBadgeCaseOpen(true);
    else if (action === 'weekly') s.setWeeklyOpen(true);
    else if (action === 'constellation') s.setConstellationOpen(true);
    else if (action === 'capsules') s.setCapsuleVaultOpen(true);
    else if (action === 'sidebar') { if (!s.isSidebarOpen) s.toggleSidebar(); }
  };

  const sections = searchGuide(query);
  return createPortal(
    <div className="fixed inset-0 z-[745] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[90vh] w-[min(58rem,96vw)] flex-col rounded-3xl border border-white/10 bg-[#070b16]/95 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-4 px-8 pt-7">
          <div>
            <p className="text-sm tracking-widest text-hologram-cyan/80">기능 안내</p>
            <h2 className="mt-1 text-2xl text-white">어디에 뭐가 있나요?</h2>
          </div>
          <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-white/65 hover:text-white">닫기</button>
        </div>
        <div className="px-8 pt-4">
          <input
            autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="기능 이름이나 하고 싶은 일로 찾기 (예: 순서, 타이머, 약점)"
            className="w-full rounded-xl border border-white/12 bg-black/30 px-4 py-2.5 text-white placeholder:text-white/35 focus:border-hologram-cyan/60 focus:outline-none"
          />
        </div>
        <div className="custom-scrollbar mt-4 overflow-y-auto px-8 pb-8">
          {sections.length === 0 && <p className="mt-6 text-white/55">맞는 기능이 없어요. 다른 말로 찾아보세요.</p>}
          {sections.map(section => (
            <section key={section.title} className="mt-5 first:mt-1">
              <h3 className="text-sm text-white/50">{section.title}</h3>
              <ul className="mt-2 grid gap-2 md:grid-cols-2">
                {section.items.map(item => (
                  <li key={item.name} className="flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-white">{item.name}</p>
                      <p className="text-xs text-hologram-cyan/75">{item.where}</p>
                      <p className="mt-1 text-sm leading-6 text-white/65">{item.what}</p>
                    </div>
                    {item.action && (
                      <button onClick={() => open(item.action!)} className="shrink-0 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/80 hover:border-hologram-cyan/60 hover:text-white">열기</button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
};
