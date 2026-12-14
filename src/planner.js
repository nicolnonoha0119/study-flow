
export const todayString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const addDays = (s, n) => {
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const weekday = (s) =>
  new Date(`${s}T12:00:00`).getDay();

export const formatDate = (s) =>
  new Date(`${s}T12:00:00`).toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short"
  });

export function isAvailable(task, date) {
  // 除外日が最優先
  const excluded = (task.excluded_dates || []).includes(date);
  if (excluded) return false;

  // 曜日指定
  const dayMatch = (task.available_weekdays || []).includes(
    weekday(date)
  );

  // 個別の日付指定
  const dateMatch = (task.selected_dates || []).includes(date);

  return dayMatch || dateMatch;
}

export function getPlan(task, fromDate = todayString()) {
  const remaining = Math.max(
    0,
    Number(task.total_pages) - Number(task.current_page)
  );

  if (!remaining) return [];

  const days = [];

  for (
    let d = fromDate, i = 0;
    d <= task.deadline && i < 500;
    d = addDays(d, 1), i++
  ) {
    if (d >= task.start_date && isAvailable(task, d)) {
      days.push(d);
    }
  }

  if (!days.length) return [];

  const base = Math.floor(remaining / days.length);
  const extra = remaining % days.length;

  let cursor = Number(task.current_page) + 1;

  return days.map((date, index) => {
    const count = base + (index < extra ? 1 : 0);

    const start = cursor;
    const end = cursor + count - 1;

    cursor += count;

    return count
      ? { date, start, end, pages: count }
      : null;
  }).filter(Boolean);
}

export function getTasksForDate(tasks, date) {
  return tasks.flatMap(task =>
    getPlan(task, todayString())
      .filter(item => item.date === date)
      .map(item => ({ ...item, task }))
  );
}
