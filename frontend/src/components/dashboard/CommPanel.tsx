interface Props {
  color: string;
}

export const CommPanel = ({ color }: Props) => {
  return (
    <div className="flex flex-col items-center justify-center h-full p-6 bg-black/40 backdrop-blur-3xl border border-white/5 rounded-xl shadow-2xl relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1" style={{ backgroundColor: color, opacity: 0.8 }} />
      <h2 className="text-white/60 font-medium tracking-[0.2em] mb-8 text-sm">COMMUNICATION LINK</h2>

      <div className="relative w-32 h-32 rounded-full border border-white/10 flex items-center justify-center">
        <div className="absolute inset-0 rounded-full animate-ping opacity-20" style={{ backgroundColor: color }} />
        <span className="h-3 w-3 rounded-full bg-white/80" aria-hidden="true" />
      </div>

      <div className="mt-10 text-center">
        <p className="text-white/40 text-xs tracking-widest mb-1">STATUS</p>
        <p className="text-white text-sm tracking-widest " style={{ color }}>SECURE_CONNECTION</p>
      </div>
    </div>
  );
};
