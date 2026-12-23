export function Loading({ progress, label, error }: { progress: number; label: string; error: string | null }) {
  return (
    <div className="loading" role="status">
      <h1>Voidfront</h1>
      {error ? (
        <p>{error}</p>
      ) : (
        <>
          <div className="bar">
            <i style={{ transform: `scaleX(${progress})` }} />
          </div>
          <p>{label}</p>
        </>
      )}
    </div>
  );
}
