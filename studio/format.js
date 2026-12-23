export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return ms ? "<1s" : "0s";
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return seconds + "s";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 10) {
    const rest = seconds % 60;
    return minutes + "m" + (rest ? " " + rest + "s" : "");
  }
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  if (hours < 48)
    return hours + "h" + (minutes % 60 ? " " + (minutes % 60) + "m" : "");
  const days = Math.floor(hours / 24);
  return days + "d" + (hours % 24 ? " " + (hours % 24) + "h" : "");
}

export function elapsed(item, now) {
  return duration(
    (item.end ? Date.parse(item.end) : now) - Date.parse(item.start),
  );
}

export function clock(value) {
  return new Date(value).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function dateTime(value) {
  if (!value) return "Not recorded";
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ago(value, now) {
  const ms = now - Date.parse(value);
  if (!Number.isFinite(ms)) return "";
  if (ms < 60000) return "just now";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + " h ago";
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : days + " days ago";
}

function dayKey(value) {
  const d = new Date(value);
  return [d.getFullYear(), d.getMonth(), d.getDate()].join("-");
}

export function dayName(value, now) {
  if (!value) return "Undated";
  if (dayKey(value) === dayKey(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey(value) === dayKey(yesterday)) return "Yesterday";
  return new Date(value).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

export const count = (n, one, many = one + "s") =>
  n + " " + (n === 1 ? one : many);
