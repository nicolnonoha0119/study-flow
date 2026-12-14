export const todayString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
export const addDays = (s, n) => {
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate()+n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
export const weekday = (s) => new Date(`${s}T12:00:00`).getDay();
export const formatDate = (s) => new Date(`${s}T12:00:00`).toLocaleDateString("ja-JP",{month:"long",day:"numeric",weekday:"short"});

export function isAvailable(task, date) {
  const dayMatch = (task.available_weekdays || []).includes(weekday(date));
  const dateMatch = (task.selected_dates || []).includes(date);
  // 曜日と個別日付はどちらも指定可能。指定した条件のいずれかに合えば学習日。
  return dayMatch || dateMatch;
}

export function getPlan(task, fromDate = todayString()) {
  const remaining = Math.max(0, Number(task.total_pages) - Number(task.current_page));
  if (!remaining) return [];
  const days = [];
  for (let d = fromDate, i = 0; d <= task.deadline && i < 500; d = addDays(d,1), i++) {
    if (d >= task.start_date && isAvailable(task,d)) days.push(d);
  }
  if (!days.length) return [];
  const base = Math.floor(remaining / days.length);
  const extra = remaining % days.length;
  let cursor = Number(task.current_page) + 1;
  return days.map((date,index) => {
    const count = base + (index < extra ? 1 : 0);
    const start = cursor;
    const end = cursor + count - 1;
    cursor += count;
    return count ? {date,start,end,pages:count} : null;
  }).filter(Boolean);
}
export function getTasksForDate(tasks,date) {
  return tasks.flatMap(task => getPlan(task,todayString())
    .filter(item => item.date === date)
    .map(item => ({...item, task})));
}
