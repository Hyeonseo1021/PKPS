import { useAppStore } from '../../store/appStore';

interface Props {
  color: string;
}

export const RadarPanel = ({ color }: Props) => {
  const asteroids = 0;
  const progress = 75; // Todo: 연동
  
  return (
    <div className="flex flex-col p-8 bg-black/40 backdrop-blur-3xl border border-white/5 rounded-xl shadow-2xl relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1" style={{ backgroundColor: color, opacity: 0.8 }} />
      
      <h2 className="text-white/60 font-medium tracking-[0.2em] mb-6 text-sm">ORBITAL RADAR</h2>
      
      <div className="flex justify-between items-end mb-8">
        <div>
          <p className="text-white/40 text-xs tracking-widest mb-1">INCOMING ANOMALIES</p>
          <p className="text-2xl font-light text-white">{asteroids}</p>
        </div>
        <div className="text-right">
          <p className="text-white/40 text-xs tracking-widest mb-1">SYSTEM INTEGRITY</p>
          <p className="text-2xl font-light" style={{ color }}>{progress}%</p>
        </div>
      </div>
      
      <div className="w-full bg-white/5 rounded-full h-1 overflow-hidden">
        <div className="h-full transition-all duration-1000" style={{ width: `${progress}%`, backgroundColor: color, boxShadow: `0 0 10px ${color}` }}></div>
      </div>
    </div>
  );
};
