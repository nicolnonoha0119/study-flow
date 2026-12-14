
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { supabase, isSupabaseConfigured } from "./supabase";
import {
  addDays,
  formatDate,
  getPlan,
  getTasksForDate,
  todayString
} from "./planner";
import "./styles.css";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

const blankForm = () => ({
  title: "",
  subject: "数学",
  description: "",
  total_pages: "",
  current_page: "0",
  start_date: todayString(),
  deadline: addDays(todayString(), 30),
  available_weekdays: [],
  selected_dates: [],
  excluded_dates: []
});

function App() {
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [authMessage, setAuthMessage] = useState("");

  const [tasks, setTasks] = useState([]);
  const [dailyPlans, setDailyPlans] = useState([]);

  const [tab, setTab] = useState("today");
  const [today, setToday] = useState(todayString());
  const [selectedDate, setSelectedDate] = useState(todayString());

  const [form, setForm] = useState(blankForm());
  const [dateToAdd, setDateToAdd] = useState(todayString());
  const [dateToExclude, setDateToExclude] = useState(todayString());

  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // 日付が変わったことを検知する
  useEffect(() => {
    const checkDate = () => {
      const current = todayString();

      setToday(previous =>
        previous === current ? previous : current
      );
    };

    const timer = setInterval(checkDate, 30000);

    window.addEventListener("focus", checkDate);

    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", checkDate);
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });

    return () => subscription.unsubscribe();
  }, []);

  /**
   * タスクと日別予定を読み込む。
   *
   * 今日の予定がすでに作成されている場合は、
   * その日の範囲を変更しない。
   *
   * forceTaskIds に含まれるタスクは、
   * 編集後に予定を作り直す。
   */
  async function loadTasks({ forceTaskIds = [] } = {}) {
    if (!session?.user) return;

    setLoading(true);
    setError("");

    const currentDate = todayString();

    const { data: taskData, error: taskError } = await supabase
      .from("sf_tasks")
      .select("*")
      .order("created_at", { ascending: true });

    if (taskError) {
      setError(taskError.message);
      setLoading(false);
      return;
    }

    const currentTasks = taskData || [];

    const { data: planData, error: planError } = await supabase
      .from("sf_daily_plans")
      .select("*");

    if (planError) {
      setError(
        "日別予定の読み込みに失敗しました。Supabaseのテーブル設定を確認してください。\n" +
        planError.message
      );
      setTasks(currentTasks);
      setLoading(false);
      return;
    }

    const currentPlans = planData || [];
    const forceSet = new Set(forceTaskIds);

    for (const task of currentTasks) {
      const futurePlans = currentPlans.filter(
        plan =>
          plan.task_id === task.id &&
          plan.plan_date >= currentDate
      );

      const alreadyGeneratedToday = futurePlans.some(
        plan => plan.generated_on === currentDate
      );

      // 今日すでに作成済みなら範囲を変更しない
      if (
        alreadyGeneratedToday &&
        !forceSet.has(task.id)
      ) {
        continue;
      }

      // 今日以降の古い予定だけを削除
      const { error: deleteError } = await supabase
        .from("sf_daily_plans")
        .delete()
        .eq("task_id", task.id)
        .gte("plan_date", currentDate);

      if (deleteError) {
        setError(deleteError.message);
        setLoading(false);
        return;
      }

      // 今日から先の予定を新しく計算
      const newPlans = getPlan(task, currentDate);

      if (newPlans.length > 0) {
        const rows = newPlans.map(item => ({
          task_id: task.id,
          user_id: session.user.id,
          plan_date: item.date,
          start_page: item.start,
          end_page: item.end,
          generated_on: currentDate
        }));

        const { error: insertError } = await supabase
          .from("sf_daily_plans")
          .insert(rows);

        if (insertError) {
          setError(insertError.message);
          setLoading(false);
          return;
        }
      }
    }

    // 保存後の日別予定を再取得
    const { data: updatedPlans, error: updatedPlanError } =
      await supabase
        .from("sf_daily_plans")
        .select("*");

    if (updatedPlanError) {
      setError(updatedPlanError.message);
      setLoading(false);
      return;
    }

    setTasks(currentTasks);
    setDailyPlans(updatedPlans || []);
    setLoading(false);
  }

  useEffect(() => {
    if (session?.user?.id) {
      loadTasks();
    }
  }, [session?.user?.id, today]);

  async function authenticate(e) {
    e.preventDefault();
    setAuthMessage("");

    const action =
      authMode === "login"
        ? supabase.auth.signInWithPassword({ email, password })
        : supabase.auth.signUp({ email, password });

    const { error } = await action;

    setAuthMessage(
      error
        ? error.message
        : authMode === "login"
          ? "ログインしました。"
          : "確認メールを送信しました。メールをご確認ください。"
    );
  }

  async function signOut() {
    await supabase.auth.signOut();
    setTasks([]);
    setDailyPlans([]);
  }

  function openNew() {
    setEditing(null);
    setForm(blankForm());
    setDateToAdd(todayString());
    setDateToExclude(todayString());
    setError("");
    setTab("manage");
  }

  function openEdit(task) {
    setEditing(task.id);

    setForm({
      ...task,
      description: task.description || "",
      total_pages: String(task.total_pages),
      current_page: String(task.current_page),
      available_weekdays: task.available_weekdays || [],
      selected_dates: task.selected_dates || [],
      excluded_dates: task.excluded_dates || []
    });

    setDateToAdd(todayString());
    setDateToExclude(todayString());
    setError("");
    setTab("manage");
  }

  async function saveTask(e) {
    e.preventDefault();
    setError("");

    const total = Number(form.total_pages);
    const current = Number(form.current_page);

    if (!form.title.trim()) {
      return setError("教材・タスク名を入力してください。");
    }

    if (!Number.isInteger(total) || total < 1) {
      return setError("総ページ数は1以上の整数にしてください。");
    }

    if (
      !Number.isInteger(current) ||
      current < 0 ||
      current > total
    ) {
      return setError("現在のページ数を確認してください。");
    }

    if (form.deadline < form.start_date) {
      return setError("締切日は開始日以降にしてください。");
    }

    if (
      !form.available_weekdays.length &&
      !form.selected_dates.length
    ) {
      return setError("曜日または追加日を1つ以上選択してください。");
    }

    const payload = {
      title: form.title.trim(),
      subject: form.subject.trim() || "その他",
      description: form.description || "",
      total_pages: total,
      current_page: current,
      start_date: form.start_date,
      deadline: form.deadline,
      available_weekdays: form.available_weekdays,
      selected_dates: form.selected_dates,
      excluded_dates: form.excluded_dates
    };

    let taskId = editing;

    if (editing) {
      const { error } = await supabase
        .from("sf_tasks")
        .update(payload)
        .eq("id", editing);

      if (error) {
        return setError(error.message);
      }
    } else {
      const { data, error } = await supabase
        .from("sf_tasks")
        .insert({
          ...payload,
          user_id: session.user.id
        })
        .select("id")
        .single();

      if (error) {
        return setError(error.message);
      }

      taskId = data.id;
    }

    await loadTasks({ forceTaskIds: [taskId] });

    setTab("today");
    setEditing(null);
    setForm(blankForm());
  }

  /**
   * 進捗の保存。
   * 今日の予定範囲は再計算しない。
   */
  async function updateProgress(task, value) {
    const page = Math.max(
      0,
      Math.min(
        Number(task.total_pages),
        Number(value) || 0
      )
    );

    const { error } = await supabase
      .from("sf_tasks")
      .update({ current_page: page })
      .eq("id", task.id);

    if (error) {
      setError(error.message);
    } else {
      // 今日作成済みの予定は維持される
      await loadTasks();
    }
  }

  async function deleteTask(task) {
    if (!window.confirm(`「${task.title}」を削除しますか？`)) {
      return;
    }

    const { error } = await supabase
      .from("sf_tasks")
      .delete()
      .eq("id", task.id);

    if (error) {
      setError(error.message);
    } else {
      await loadTasks();
    }
  }

  function toggleWeekday(day) {
    setForm(f => ({
      ...f,
      available_weekdays: f.available_weekdays.includes(day)
        ? f.available_weekdays.filter(x => x !== day)
        : [...f.available_weekdays, day].sort()
    }));
  }

  function addSpecificDate() {
    if (
      !dateToAdd ||
      dateToAdd < form.start_date ||
      dateToAdd > form.deadline
    ) {
      return setError("追加日は開始日から締切日の範囲にしてください。");
    }

    setForm(f => ({
      ...f,
      selected_dates: [...new Set([
        ...f.selected_dates,
        dateToAdd
      ])].sort()
    }));

    setError("");
  }

  function addExcludedDate() {
    if (
      !dateToExclude ||
      dateToExclude < form.start_date ||
      dateToExclude > form.deadline
    ) {
      return setError("除外日は開始日から締切日の範囲にしてください。");
    }

    setForm(f => ({
      ...f,
      excluded_dates: [...new Set([
        ...f.excluded_dates,
        dateToExclude
      ])].sort()
    }));

    setError("");
  }

  // 今日に割り当てられた全予定
  const plannedTodayTasks = useMemo(
    () => getTasksForDate(tasks, dailyPlans, today),
    [tasks, dailyPlans, today]
  );

  // 今日の範囲を完了した教材は今日のタスクから非表示
  const todayTasks = useMemo(
    () =>
      plannedTodayTasks.filter(
        item =>
          Number(item.task.current_page) < Number(item.end)
      ),
    [plannedTodayTasks]
  );

  // カレンダーで選択した日の予定
  const selectedTasks = useMemo(
    () => getTasksForDate(tasks, dailyPlans, selectedDate),
    [tasks, dailyPlans, selectedDate]
  );

  const groupedTodayTasks = useMemo(() => {
    return todayTasks.reduce((groups, item) => {
      const subject = item.task.subject || "その他";

      if (!groups[subject]) {
        groups[subject] = [];
      }

      groups[subject].push(item);
      return groups;
    }, {});
  }, [todayTasks]);

  const groupedAllTasks = useMemo(() => {
    return tasks.reduce((groups, task) => {
      const subject = task.subject || "その他";

      if (!groups[subject]) {
        groups[subject] = [];
      }

      groups[subject].push(task);
      return groups;
    }, {});
  }, [tasks]);

  // 完了済みのものも含めた今日の予定ページ数
  const totalToday = plannedTodayTasks.reduce(
    (n, item) => n + item.pages,
    0
  );

  const completedCount = tasks.filter(
    t => Number(t.current_page) >= Number(t.total_pages)
  ).length;

  if (!isSupabaseConfigured) {
    return (
      <main className="setup">
        <div className="setup-card">
          <div className="logo">S</div>
          <h1>StudyFlowの初期設定</h1>
          <p>クラウド保存を使うには、Supabaseの接続情報が必要です。</p>
          <ol>
            <li>Supabaseでプロジェクトを作成</li>
            <li>プロジェクトのURLとanon keyを取得</li>
            <li><code>.env.example</code>を複製して<code>.env</code>にし、値を設定</li>
            <li>Supabase SQL EditorでSQLを実行</li>
          </ol>
          <p className="muted">詳しい手順はREADME.mdに記載しています。</p>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth-wrap">
        <form className="auth-card" onSubmit={authenticate}>
          <div className="logo">S</div>
          <h1>StudyFlow</h1>
          <p className="muted">学習タスクを、シンプルに管理。</p>

          <div className="switch">
            <button
              type="button"
              className={authMode === "login" ? "active" : ""}
              onClick={() => setAuthMode("login")}
            >
              ログイン
            </button>
            <button
              type="button"
              className={authMode === "signup" ? "active" : ""}
              onClick={() => setAuthMode("signup")}
            >
              新規登録
            </button>
          </div>

          <label>
            メールアドレス
            <input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </label>

          <label>
            パスワード
            <input
              type="password"
              minLength="6"
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>

          <button className="primary full" type="submit">
            {authMode === "login" ? "ログイン" : "アカウントを作成"}
          </button>

          {authMessage && <p className="notice">{authMessage}</p>}
        </form>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="logo small">S</div>
          <span>StudyFlow</span>
        </div>

        <div className="user-area">
          <span>{session.user.email}</span>
          <button className="text-button" onClick={signOut}>
            ログアウト
          </button>
        </div>
      </header>

      <main className="content">
        <div className="heading-row">
          <div>
            <p className="eyebrow">STUDY TASK MANAGER</p>
            <h1>
              {tab === "today"
                ? "今日のタスク"
                : tab === "manage"
                  ? editing
                    ? "タスクを編集"
                    : "タスクを追加"
                  : tab === "list"
                    ? "タスク一覧"
                    : "日別一覧"}
            </h1>
            <p className="muted">{formatDate(today)}</p>
          </div>

          {tab !== "manage" && (
            <button className="primary" onClick={openNew}>
              ＋ タスクを追加
            </button>
          )}
        </div>

        <nav className="tabs">
          <button
            className={tab === "today" ? "selected" : ""}
            onClick={() => setTab("today")}
          >
            今日
          </button>

          <button
            className={tab === "list" ? "selected" : ""}
            onClick={() => setTab("list")}
          >
            タスク一覧
          </button>

          <button
            className={tab === "manage" ? "selected" : ""}
            onClick={() => {
              setEditing(null);
              setForm(blankForm());
              setError("");
              setTab("manage");
            }}
          >
            タスク管理
          </button>

          <button
            className={tab === "calendar" ? "selected" : ""}
            onClick={() => setTab("calendar")}
          >
            日別一覧
          </button>
        </nav>

        {error && <div className="error">{error}</div>}

        {loading && <p>読み込み中...</p>}

        {tab === "today" && (
          <section>
            <div className="summary">
              <div>
                <span>今日の予定ページ</span>
                <strong>{totalToday}<small> ページ</small></strong>
              </div>
              <div>
                <span>登録タスク</span>
                <strong>{tasks.length}<small> 件</small></strong>
              </div>
              <div>
                <span>完了した教材</span>
                <strong>{completedCount}<small> 件</small></strong>
              </div>
            </div>

            {todayTasks.length === 0 ? (
              <div className="empty">
                <h3>今日のタスクはありません</h3>
                <p>
                  今日の予定をすべて完了したか、
                  今日の学習予定が登録されていません。
                </p>
                <button className="primary" onClick={openNew}>
                  タスクを追加
                </button>
              </div>
            ) : (
              Object.entries(groupedTodayTasks).map(([subject, items]) => (
                <section className="subject-group" key={subject}>
                  <h2>{subject}</h2>
                  <div className="task-list">
                    {items.map(item => (
                      <TaskCard
                        key={item.task.id}
                        item={item}
                        onProgress={updateProgress}
                        onEdit={openEdit}
                        onDelete={deleteTask}
                      />
                    ))}
                  </div>
                </section>
              ))
            )}
          </section>
        )}

        {tab === "list" && (
          <section>
            <div className="summary">
              <div>
                <span>登録タスク</span>
                <strong>{tasks.length}<small> 件</small></strong>
              </div>
              <div>
                <span>完了した教材</span>
                <strong>{completedCount}<small> 件</small></strong>
              </div>
              <div>
                <span>進行中の教材</span>
                <strong>{tasks.length - completedCount}<small> 件</small></strong>
              </div>
            </div>

            {tasks.length === 0 ? (
              <div className="empty">
                <h3>タスクがまだありません</h3>
                <p>教材や学習タスクを登録してみましょう。</p>
                <button className="primary" onClick={openNew}>
                  ＋ タスクを追加
                </button>
              </div>
            ) : (
              Object.entries(groupedAllTasks).map(([subject, items]) => (
                <section className="subject-group" key={subject}>
                  <h2>{subject}</h2>

                  <div className="task-list">
                    {items.map(task => (
                      <TaskListCard
                        key={task.id}
                        task={task}
                        onEdit={openEdit}
                        onDelete={deleteTask}
                      />
                    ))}
                  </div>
                </section>
              ))
            )}
          </section>
        )}

        {tab === "manage" && (
          <section className="panel">
            <form onSubmit={saveTask}>
              <div className="form-grid">
                <label className="wide">
                  教材・タスク名
                  <input
                    required
                    value={form.title}
                    onChange={e => setForm({
                      ...form,
                      title: e.target.value
                    })}
                    placeholder="例：青チャート 数学III"
                  />
                </label>

                <label>
                  科目
                  <input
                    value={form.subject}
                    onChange={e => setForm({
                      ...form,
                      subject: e.target.value
                    })}
                    placeholder="数学"
                  />
                </label>

                <label>
                  総ページ数・問題数
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={form.total_pages}
                    onChange={e => setForm({
                      ...form,
                      total_pages: e.target.value
                    })}
                  />
                </label>

                <label>
                  現在のページ数・問題数
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={form.current_page}
                    onChange={e => setForm({
                      ...form,
                      current_page: e.target.value
                    })}
                  />
                </label>

                <label>
                  開始日
                  <input
                    type="date"
                    required
                    value={form.start_date}
                    onChange={e => setForm({
                      ...form,
                      start_date: e.target.value
                    })}
                  />
                </label>

                <label>
                  締切日
                  <input
                    type="date"
                    required
                    min={form.start_date}
                    value={form.deadline}
                    onChange={e => setForm({
                      ...form,
                      deadline: e.target.value
                    })}
                  />
                </label>

                <label className="wide">
                  タスクの説明
                  <textarea
                    rows="4"
                    value={form.description}
                    onChange={e => setForm({
                      ...form,
                      description: e.target.value
                    })}
                    placeholder="例：積分を優先して進める。間違えた問題には印をつける。"
                  />
                </label>
              </div>

              <div className="choice-section">
                <h3>① 学習できる曜日</h3>
                <p className="muted">
                  毎週決まった曜日に取り組む場合に選択してください。
                </p>

                <div className="weekday-row">
                  {WEEKDAYS.map((w, i) => (
                    <button
                      type="button"
                      key={w}
                      className={`day-chip ${
                        form.available_weekdays.includes(i) ? "chosen" : ""
                      }`}
                      onClick={() => toggleWeekday(i)}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              <div className="choice-section">
                <h3>② 学習する日を個別に追加</h3>
                <p className="muted">
                  曜日に関係なく、この日だけ学習する場合に使えます。
                </p>

                <div className="date-add">
                  <input
                    aria-label="追加する日付"
                    type="date"
                    min={form.start_date}
                    max={form.deadline}
                    value={dateToAdd}
                    onChange={e => setDateToAdd(e.target.value)}
                  />
                  <button
                    type="button"
                    className="secondary"
                    onClick={addSpecificDate}
                  >
                    日付を追加
                  </button>
                </div>

                {form.selected_dates.length > 0 ? (
                  <div className="date-chips">
                    {form.selected_dates.map(d => (
                      <span className="date-chip" key={d}>
                        {formatDate(d)}
                        <button
                          type="button"
                          aria-label={`${d}を削除`}
                          onClick={() => setForm(f => ({
                            ...f,
                            selected_dates: f.selected_dates.filter(
                              x => x !== d
                            )
                          }))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="subtle">個別の日付はまだ選択されていません。</p>
                )}
              </div>

              <div className="choice-section">
                <h3>③ 勉強できない日を登録</h3>
                <p className="muted">
                  登録した日は学習予定から除外されます。
                  曜日指定や個別追加日よりも、除外日の設定が優先されます。
                </p>

                <div className="date-add">
                  <input
                    aria-label="勉強できない日"
                    type="date"
                    min={form.start_date}
                    max={form.deadline}
                    value={dateToExclude}
                    onChange={e => setDateToExclude(e.target.value)}
                  />
                  <button
                    type="button"
                    className="secondary"
                    onClick={addExcludedDate}
                  >
                    勉強できない日を追加
                  </button>
                </div>

                {form.excluded_dates.length > 0 ? (
                  <div className="date-chips">
                    {form.excluded_dates.map(d => (
                      <span className="date-chip" key={d}>
                        {formatDate(d)}
                        <button
                          type="button"
                          aria-label={`${d}の除外を解除`}
                          onClick={() => setForm(f => ({
                            ...f,
                            excluded_dates: f.excluded_dates.filter(
                              x => x !== d
                            )
                          }))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="subtle">勉強できない日は登録されていません。</p>
                )}
              </div>

              <div className="form-note">
                選択した曜日・追加日を学習日として、勉強できない日を除いた
                日程に残りのページを均等に割り振ります。
                進捗を入力しても当日の予定範囲は変わらず、翌日に再計算されます。
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setTab("list")}
                >
                  キャンセル
                </button>
                <button type="submit" className="primary">
                  {editing ? "変更を保存" : "タスクを登録"}
                </button>
              </div>
            </form>
          </section>
        )}

        {tab === "calendar" && (
          <section className="panel">
            <div className="calendar-head">
              <div>
                <h2>日付を選択</h2>
                <p className="muted">
                  カレンダーから日ごとの予定と進捗を確認できます。
                </p>
              </div>

              <input
                type="date"
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
              />
            </div>

            <div className="calendar-grid">
              {WEEKDAYS.map(w => (
                <div className="cal-week" key={w}>{w}</div>
              ))}

              {calendarCells(selectedDate).map((d, i) =>
                d ? (
                  <button
                    key={d}
                    className={`cal-day ${
                      d === selectedDate ? "active" : ""
                    } ${d === today ? "today" : ""}`}
                    onClick={() => setSelectedDate(d)}
                  >
                    <span>{Number(d.slice(-2))}</span>
                    {getTasksForDate(tasks, dailyPlans, d).length > 0 && <i />}
                  </button>
                ) : (
                  <div key={`blank-${i}`} className="cal-day blank" />
                )
              )}
            </div>

            <h3 className="selected-date-title">
              {formatDate(selectedDate)}のタスク
            </h3>

            {selectedTasks.length === 0 ? (
              <p className="subtle">この日の予定はありません。</p>
            ) : (
              <div className="task-list">
                {selectedTasks.map(item => (
                  <TaskCard
                    key={item.task.id}
                    item={item}
                    onProgress={updateProgress}
                    onEdit={openEdit}
                    onDelete={deleteTask}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer>StudyFlow · 学習タスク管理</footer>
    </div>
  );
}

function TaskListCard({ task, onEdit, onDelete }) {
  const percent = Math.round(
    Number(task.current_page) / Number(task.total_pages) * 100
  );

  const completed = Number(task.current_page) >= Number(task.total_pages);

  return (
    <article className="task-card">
      <div className="task-main">
        <div className="task-meta">
          <span>{task.subject}</span>
          <span>{completed ? "完了" : "進行中"}</span>
        </div>

        <h3>{task.title}</h3>

        {task.description ? (
          <p className="task-description">{task.description}</p>
        ) : (
          <p className="subtle">説明はまだ登録されていません。</p>
        )}

        <p className="range">
          進捗：{task.current_page} / {task.total_pages}
        </p>

        <p className="range">
          期限：{formatDate(task.deadline)}
        </p>

        <div className="progress-track">
          <div style={{ width: `${percent}%` }} />
        </div>

        <div className="progress-label">
          <span>全体の進捗</span>
          <b>{percent}%</b>
        </div>
      </div>

      <div className="card-actions">
        <button onClick={() => onEdit(task)}>編集</button>
        <button
          className="danger-text"
          onClick={() => onDelete(task)}
        >
          削除
        </button>
      </div>
    </article>
  );
}

function calendarCells(date) {
  const [y, m] = date.split("-").map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();

  const prefix = Array(first).fill(null);

  return [
    ...prefix,
    ...Array.from(
      { length: count },
      (_, i) =>
        `${y}-${String(m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`
    )
  ];
}

function TaskCard({ item, onProgress, onEdit, onDelete }) {
  const { task, start, end, pages } = item;

  const [pageValue, setPageValue] = useState(
    String(task.current_page)
  );

  useEffect(() => {
    setPageValue(String(task.current_page));
  }, [task.current_page]);

  // 今日・選択日の予定範囲のうち完了したページ数
  const completedPages = Math.min(
    pages,
    Math.max(
      0,
      Number(task.current_page) - start + 1
    )
  );

  // 予定範囲に対する進捗率
  const rangePercent =
    pages > 0
      ? Math.round(completedPages / pages * 100)
      : 0;

  return (
    <article className="task-card">
      <div className="task-main">
        <div className="task-meta">
          <span>{task.subject}</span>
          <span>今日・選択日の予定</span>
        </div>

        <h3>{task.title}</h3>

        {task.description && (
          <p className="task-description">{task.description}</p>
        )}

        <p className="range">
          予定範囲：P.{start}〜{end}
        </p>

        <p className="range">
          完了ページ：{completedPages} / {pages}ページ
        </p>

        <div className="progress-track">
          <div style={{ width: `${rangePercent}%` }} />
        </div>

        <div className="progress-label">
          <span>予定範囲の進捗</span>
          <b>{rangePercent}%</b>
        </div>
      </div>

      <div className="progress-edit">
        <label>
          現在のページ
          <input
            type="number"
            min="0"
            max={task.total_pages}
            value={pageValue}
            onChange={e => setPageValue(e.target.value)}
            onBlur={() => {
              if (Number(pageValue) !== Number(task.current_page)) {
                onProgress(task, pageValue);
              }
            }}
            onKeyDown={e => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </label>

        <span>/ {task.total_pages} ページ</span>
      </div>

      <div className="card-actions">
        <button onClick={() => onEdit(task)}>編集</button>
        <button
          className="danger-text"
          onClick={() => onDelete(task)}
        >
          削除
        </button>
      </div>
    </article>
  );
}

createRoot(document.getElementById("root")).render(<App />);
