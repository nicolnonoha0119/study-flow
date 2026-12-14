
export const todayString = () => {
  const d = new Date();

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
};

export const addDays = (s, n) => {
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate() + n);

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
};

export const weekday = s =>
  new Date(`${s}T12:00:00`).getDay();

export const formatDate = s =>
  new Date(`${s}T12:00:00`).toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short"
  });

export function isAvailable(task, date) {
  if ((task.excluded_dates || []).includes(date)) {
    return false;
  }

  const dayMatch = (task.available_weekdays || []).includes(
    weekday(date)
  );

  const dateMatch = (task.selected_dates || []).includes(date);

  return dayMatch || dateMatch;
}

/**
 * 指定日以降の残りページを、学習可能日に均等配分する。
 * この関数は予定を計算するだけで、データベースは変更しない。
 */
export function getPlan(task, fromDate = todayString()) {
  const total = Number(task.total_pages);
  const current = Number(task.current_page);

  const remaining = Math.max(0, total - current);

  if (
    remaining === 0 ||
    !task.deadline ||
    task.deadline < fromDate
  ) {
    return [];
  }

  const firstDate =
    fromDate > task.start_date ? fromDate : task.start_date;

  const days = [];

  for (
    let date = firstDate, i = 0;
    date <= task.deadline && i < 1000;
    date = addDays(date, 1), i++
  ) {
    if (isAvailable(task, date)) {
      days.push(date);
    }
  }

  if (days.length === 0) {
    return [];
  }

  const base = Math.floor(remaining / days.length);
  const extra = remaining % days.length;

  let cursor = current + 1;

  return days.map((date, index) => {
    const count = base + (index < extra ? 1 : 0);

    const start = cursor;
    const end = cursor + count - 1;

    cursor += count;

    return {
      date,
      start,
      end,
      pages: count
    };
  }).filter(item => item.pages > 0);
}

/**
 * データベースに保存した日別予定を、画面表示用の形式に変換する。
 */
export function getTasksForDate(tasks, dailyPlans, date) {
  const taskMap = new Map(
    tasks.map(task => [task.id, task])
  );

  return dailyPlans
    .filter(plan => plan.plan_date === date)
    .map(plan => {
      const task = taskMap.get(plan.task_id);

      if (!task) {
        return null;
      }

      return {
        date: plan.plan_date,
        start: Number(plan.start_page),
        end: Number(plan.end_page),
        pages:
          Number(plan.end_page) -
          Number(plan.start_page) +
          1,
        task
      };
    })
    .filter(Boolean);
}
