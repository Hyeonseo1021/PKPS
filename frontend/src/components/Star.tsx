export const Star = () => {
  return (
    <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none">
      <div className="w-32 h-32 bg-neon-yellow rounded-full shadow-star-glow flex items-center justify-center">
        <span className="text-space-black font-bold text-lg">현서</span>
      </div>
    </div>
  );
};
