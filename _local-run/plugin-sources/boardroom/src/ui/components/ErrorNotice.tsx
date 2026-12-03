function ErrorNotice({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: Error;
  onRetry?: () => void;
}) {
  return (
    <div role={"alert"} className={"br-notice br-notice-error br-stack"}>
      <p>
        <strong>{title}</strong>
      </p>
      <p>{error.message}</p>
      {onRetry ? (
        <div className={"br-row"}>
          <button type={"button"} className={"br-btn"} onClick={onRetry}>
            {"重试"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
function LiveUpdatesNotice({
  error,
  intervalMs,
}: {
  error: Error | null;
  intervalMs?: number | null;
}) {
  if (!error) return null;
  const every = intervalMs
    ? `，每 ${Math.round(intervalMs / 1e3)} 秒检查更新`
    : "";
  return (
    <p
      role={"status"}
      className={"br-muted br-small"}
      data-testid={"live-updates-notice"}
    >
      {"实时推送暂不可用（"}
      {"已切换为定时刷新"}
      {"）。页面将自动刷新"}
      {every}
      {"."}
    </p>
  );
}
export { ErrorNotice, LiveUpdatesNotice };
