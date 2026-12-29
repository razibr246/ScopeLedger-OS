export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#080711] p-4 sm:p-6"
      style={{
        backgroundImage:
          'radial-gradient(60% 45% at 15% 15%, rgba(99, 102, 241, 0.16), transparent 65%), radial-gradient(50% 45% at 85% 20%, rgba(168, 85, 247, 0.13), transparent 60%), radial-gradient(55% 45% at 50% 95%, rgba(56, 189, 248, 0.08), transparent 65%)',
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />
      <div className="relative z-10 flex w-full justify-center">{children}</div>
    </div>
  );
}
