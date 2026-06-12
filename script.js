'use strict';

const STORAGE_KEY = 'finora.finance.v1';
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const todayIso = () => new Date().toISOString().slice(0, 10);
const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const expenseCategories = ['Food', 'Transport', 'Shopping', 'Bills', 'Entertainment', 'Medical', 'Other'];
const incomeCategories = ['Salary', 'Business', 'Freelance', 'Other'];

const defaultState = {
  income: [],
  expenses: [],
  loans: [],
  lent: [],
  budgets: [],
  goals: [],
  bills: [],
  seenReminders: [],
  settings: { theme: 'light' }
};

let state = loadState();
let charts = {};
let currentModal = { type: null, id: null };

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

document.addEventListener('DOMContentLoaded', initApp);

function initApp() {
  populateFilters();
  bindEvents();
  applyTheme();
  renderAll();
}

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return { ...cloneDefaultState(), ...(stored || {}) };
  } catch (error) {
    console.error('Unable to load saved data', error);
    return cloneDefaultState();
  }
}

function cloneDefaultState() {
  return JSON.parse(JSON.stringify(defaultState));
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function bindEvents() {
  $$('.nav-item').forEach((button) => button.addEventListener('click', () => switchSection(button.dataset.section)));
  $('#menuButton').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#themeToggle').addEventListener('click', toggleTheme);
  $('#globalSearch').addEventListener('input', renderAll);
  $('#monthFilter').addEventListener('change', renderAll);
  $('#yearFilter').addEventListener('change', renderAll);
  $('#closeModal').addEventListener('click', closeModal);
  $('#entryModal').addEventListener('click', (event) => { if (event.target.id === 'entryModal') closeModal(); });
  $('#entryForm').addEventListener('submit', handleFormSubmit);
  $('#markAllSeen').addEventListener('click', markAllRemindersSeen);
  $('#exportPdf').addEventListener('click', exportPdfReport);
  $('#backupJson').addEventListener('click', backupJson);
  $('#restoreJson').addEventListener('change', restoreJson);

  document.body.addEventListener('click', (event) => {
    const addType = event.target.closest('[data-add]')?.dataset.add;
    const quickAction = event.target.closest('[data-action]')?.dataset.action;
    const edit = event.target.closest('[data-edit]');
    const remove = event.target.closest('[data-delete]');
    const paid = event.target.closest('[data-paid]');
    const returned = event.target.closest('[data-returned]');
    const seen = event.target.closest('[data-seen]');
    const exportType = event.target.closest('[data-export]')?.dataset.export;

    if (addType) openModal(addType);
    if (quickAction === 'quick-income') openModal('income');
    if (quickAction === 'quick-expense') openModal('expense');
    if (edit) openModal(edit.dataset.editType, edit.dataset.edit);
    if (remove) deleteItem(remove.dataset.deleteType, remove.dataset.delete);
    if (paid) updateStatus('loans', paid.dataset.paid, 'Paid');
    if (returned) updateStatus('lent', returned.dataset.returned, 'Returned');
    if (seen) markReminderSeen(seen.dataset.seen);
    if (exportType) exportCsv(exportType);
  });
}

function populateFilters() {
  $('#monthFilter').innerHTML = '<option value="all">All months</option>' + monthNames.map((name, index) => `<option value="${index + 1}">${name}</option>`).join('');
  const year = new Date().getFullYear();
  const years = Array.from({ length: 9 }, (_, i) => year - 4 + i);
  $('#yearFilter').innerHTML = '<option value="all">All years</option>' + years.map((item) => `<option value="${item}" ${item === year ? 'selected' : ''}>${item}</option>`).join('');
  $('#monthFilter').value = String(new Date().getMonth() + 1);
}

function switchSection(section) {
  $$('.view').forEach((view) => view.classList.toggle('active-view', view.id === section));
  $$('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.section === section));
  $('#pageTitle').textContent = section.replace(/^\w/, (char) => char.toUpperCase()).replace('Lent', 'Money Lent');
  $('#sidebar').classList.remove('open');
}

function getFilters() {
  return {
    search: $('#globalSearch').value.trim().toLowerCase(),
    month: $('#monthFilter').value,
    year: $('#yearFilter').value
  };
}

function matchesDate(date, filters) {
  if (!date) return true;
  const value = new Date(`${date}T00:00:00`);
  const monthOk = filters.month === 'all' || value.getMonth() + 1 === Number(filters.month);
  const yearOk = filters.year === 'all' || value.getFullYear() === Number(filters.year);
  return monthOk && yearOk;
}

function stringifyRecord(record) {
  return Object.values(record).join(' ').toLowerCase();
}

function filterRecords(records, dateKey = 'date') {
  const filters = getFilters();
  return records.filter((record) => matchesDate(record[dateKey] || record.dateGiven || record.dueDate || record.expectedDate || record.month, filters))
    .filter((record) => !filters.search || stringifyRecord(record).includes(filters.search));
}

function renderAll() {
  renderDashboard();
  renderIncome();
  renderExpenses();
  renderLoans();
  renderLent();
  renderBudgets();
  renderGoals();
  renderReminders();
  saveState();
}

function sum(records, key = 'amount') {
  return records.reduce((total, record) => total + Number(record[key] || 0), 0);
}

function renderDashboard() {
  const income = filterRecords(state.income);
  const expenses = filterRecords(state.expenses);
  const pendingLoans = state.loans.filter((loan) => loan.status === 'Pending');
  const pendingLent = state.lent.filter((item) => item.status === 'Pending');
  const reminders = buildReminders({ includeSeen: true });
  const overdueLoans = reminders.filter((item) => item.id.startsWith('loan-') && item.isOverdue).length;
  const upcomingReturns = reminders.filter((item) => item.id.startsWith('lent-') && !item.isOverdue).length;

  $('#metricIncome').textContent = currency.format(sum(income));
  $('#metricExpenses').textContent = currency.format(sum(expenses));
  $('#metricBalance').textContent = currency.format(sum(income) - sum(expenses));
  $('#metricLoans').textContent = pendingLoans.length;
  $('#metricLent').textContent = currency.format(sum(pendingLent));
  $('#dashboardBadges').innerHTML = `
    <span class="notice-badge ${overdueLoans ? 'danger' : 'good'}">${overdueLoans} overdue loans</span>
    <span class="notice-badge ${upcomingReturns ? 'warning' : 'good'}">${upcomingReturns} upcoming returns</span>
  `;

  renderExpenseReports(expenses);
  renderUpcomingPayments();
  renderRecentTransactions();
  renderCharts();
}

function renderExpenseReports(expenses) {
  const now = new Date();
  const day = todayIso();
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay());
  const daily = expenses.filter((item) => item.date === day);
  const weekly = expenses.filter((item) => new Date(`${item.date}T00:00:00`) >= weekStart);
  const monthly = expenses.filter((item) => new Date(`${item.date}T00:00:00`).getMonth() === now.getMonth() && new Date(`${item.date}T00:00:00`).getFullYear() === now.getFullYear());
  $('#expenseReports').innerHTML = [
    ['Daily expenses', daily],
    ['Weekly expenses', weekly],
    ['Monthly expenses', monthly]
  ].map(([label, list]) => `<div class="report-item"><strong>${currency.format(sum(list))}</strong><span class="muted">${label}</span></div>`).join('');
}

function renderUpcomingPayments() {
  const items = buildReminders({ includeSeen: true })
    .filter((item) => !item.isOverdue)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .slice(0, 5);
  $('#upcomingPayments').innerHTML = items.length ? items.map((item) => `
    <div class="list-item">
      <div><strong>${escapeHtml(item.title)}</strong><p class="muted">${item.type} · ${formatDate(item.date)}</p></div>
      <span>${currency.format(item.amount || 0)}</span>
    </div>`).join('') : emptyState('No upcoming payments');
}

function renderRecentTransactions() {
  const rows = [...state.income.map((item) => ({ ...item, type: 'Income' })), ...state.expenses.map((item) => ({ ...item, type: 'Expense' }))]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 10);
  $('#recentTransactions').innerHTML = rows.length ? rows.map((row) => `
    <tr><td>${formatDate(row.date)}</td><td>${row.type}</td><td>${escapeHtml(row.category)}</td><td>${currency.format(row.amount)}</td><td>${escapeHtml(row.notes || '')}</td></tr>
  `).join('') : tableEmpty(5, 'No transactions yet');
}

function renderIncome() {
  const rows = filterRecords(state.income).sort(sortByDateDesc);
  $('#incomeTable').innerHTML = rows.length ? rows.map((item) => `
    <tr><td>${formatDate(item.date)}</td><td>${escapeHtml(item.category)}</td><td>${currency.format(item.amount)}</td><td>${escapeHtml(item.notes || '')}</td><td>${actionButtons('income', item.id)}</td></tr>
  `).join('') : tableEmpty(5, 'No income entries match your filters');
}

function renderExpenses() {
  const rows = filterRecords(state.expenses).sort(sortByDateDesc);
  $('#expenseTable').innerHTML = rows.length ? rows.map((item) => `
    <tr><td>${formatDate(item.date)}</td><td>${escapeHtml(item.category)}</td><td>${currency.format(item.amount)}</td><td>${escapeHtml(item.notes || '')}</td><td>${actionButtons('expense', item.id)}</td></tr>
  `).join('') : tableEmpty(5, 'No expense entries match your filters');
}

function renderLoans() {
  const rows = filterRecords(state.loans, 'dueDate').sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const pending = state.loans.filter((item) => item.status === 'Pending');
  const paid = state.loans.filter((item) => item.status === 'Paid');
  const overdue = pending.filter((item) => isPast(item.dueDate));
  $('#loanSummary').innerHTML = [
    ['Pending balance', currency.format(sum(pending))],
    ['Paid loans', paid.length],
    ['Overdue loans', overdue.length]
  ].map(([label, value]) => `<div class="data-card"><strong>${value}</strong><p class="muted">${label}</p></div>`).join('');
  $('#loanTable').innerHTML = rows.length ? rows.map((loan) => `
    <tr>
      <td>${escapeHtml(loan.name)}</td><td>${currency.format(loan.amount)}</td><td>${loan.interestRate || 0}%</td><td>${formatDate(loan.dueDate)}</td>
      <td>${statusPill(loan.status, isPast(loan.dueDate) && loan.status === 'Pending')}</td>
      <td><div class="actions">${loan.status === 'Pending' ? `<button class="tiny-button" data-paid="${loan.id}">Mark paid</button>` : ''}${actionButtons('loan', loan.id)}</div></td>
    </tr>`).join('') : tableEmpty(6, 'No loans match your filters');
}

function renderLent() {
  const rows = filterRecords(state.lent, 'expectedDate').sort((a, b) => new Date(a.expectedDate) - new Date(b.expectedDate));
  $('#lentTable').innerHTML = rows.length ? rows.map((item) => `
    <tr>
      <td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.mobile)}</td><td>${currency.format(item.amount)}</td><td>${formatDate(item.dateGiven)}</td><td>${formatDate(item.expectedDate)}</td>
      <td>${statusPill(item.status, isPast(item.expectedDate) && item.status === 'Pending')}</td>
      <td><div class="actions">${item.status === 'Pending' ? `<button class="tiny-button" data-returned="${item.id}">Returned</button>` : ''}${actionButtons('lent', item.id)}</div></td>
    </tr>`).join('') : tableEmpty(7, 'No money-lent entries match your filters');
}

function renderBudgets() {
  const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const budgets = filterRecords(state.budgets, 'month');
  $('#budgetCards').innerHTML = budgets.length ? budgets.map((budget) => {
    const spent = sum(state.expenses.filter((expense) => expense.category === budget.category && expense.date.startsWith(budget.month)));
    const percent = Math.min((spent / Number(budget.limit || 1)) * 100, 100);
    return `<article class="data-card">
      <div class="panel-heading"><div><strong>${escapeHtml(budget.category)}</strong><p class="muted">${budget.month}</p></div><div class="actions">${actionButtons('budget', budget.id)}</div></div>
      <div class="progress"><span style="width:${percent}%"></span></div>
      <p>${currency.format(spent)} spent of ${currency.format(budget.limit)}</p>
    </article>`;
  }).join('') : `<div class="data-card"><p class="muted">No budgets yet. Start with ${currentMonth} and set category limits.</p></div>`;
}

function renderGoals() {
  $('#goalCards').innerHTML = state.goals.length ? state.goals.map((goal) => {
    const percent = Math.min((Number(goal.saved) / Number(goal.target || 1)) * 100, 100);
    return `<article class="data-card">
      <div class="panel-heading"><div><strong>${escapeHtml(goal.name)}</strong><p class="muted">Target ${formatDate(goal.targetDate)}</p></div><div class="actions">${actionButtons('goal', goal.id)}</div></div>
      <div class="progress"><span style="width:${percent}%"></span></div>
      <p>${currency.format(goal.saved)} saved of ${currency.format(goal.target)}</p>
    </article>`;
  }).join('') : `<div class="data-card"><p class="muted">No savings goals yet.</p></div>`;
}

function renderReminders() {
  const reminders = buildReminders({ includeSeen: true });
  const unseen = reminders.filter((item) => !item.seen).length;
  $('#navReminderBadge').textContent = unseen;
  $('#navReminderBadge').classList.toggle('hidden', unseen === 0);
  $('#reminderList').innerHTML = reminders.length ? reminders.map((item) => `
    <div class="reminder-item">
      <div>
        <strong>${escapeHtml(item.title)}</strong>
        <p class="muted">${item.type} · ${formatDate(item.date)} · ${currency.format(item.amount || 0)}</p>
      </div>
      <div class="actions">
        ${item.isOverdue ? '<span class="status danger">Overdue</span>' : '<span class="status">Upcoming</span>'}
        ${item.seen ? '<span class="status good">Seen</span>' : `<button class="tiny-button" data-seen="${item.id}">Acknowledge</button>`}
      </div>
    </div>`).join('') : emptyState('No reminders right now');
}

function buildReminders({ includeSeen = false } = {}) {
  const soon = new Date();
  soon.setDate(soon.getDate() + 7);
  const items = [
    ...state.loans.filter((item) => item.status === 'Pending').map((item) => ({
      id: `loan-${item.id}`, type: 'Loan due', title: item.name, date: item.dueDate, amount: item.amount
    })),
    ...state.lent.filter((item) => item.status === 'Pending').map((item) => ({
      id: `lent-${item.id}`, type: 'Money return', title: item.name, date: item.expectedDate, amount: item.amount
    })),
    ...state.budgets.filter((item) => item.category === 'Bills').map((item) => ({
      id: `bill-${item.id}`, type: 'Bill budget', title: `${item.category} budget check`, date: `${item.month}-28`, amount: item.limit
    }))
  ].map((item) => ({
    ...item,
    seen: state.seenReminders.includes(item.id),
    isOverdue: isPast(item.date)
  })).filter((item) => item.isOverdue || new Date(`${item.date}T00:00:00`) <= soon);
  return includeSeen ? items : items.filter((item) => !item.seen);
}

function renderCharts() {
  const labels = monthNames;
  const monthlyIncome = labels.map((_, index) => sum(state.income.filter((item) => new Date(`${item.date}T00:00:00`).getMonth() === index)));
  const monthlyExpenses = labels.map((_, index) => sum(state.expenses.filter((item) => new Date(`${item.date}T00:00:00`).getMonth() === index)));
  const savings = labels.map((_, index) => monthlyIncome[index] - monthlyExpenses[index]);
  const categoryTotals = expenseCategories.map((category) => sum(state.expenses.filter((item) => item.category === category)));

  drawChart('cashFlowChart', 'line', {
    labels,
    datasets: [
      { label: 'Income', data: monthlyIncome, borderColor: '#0f8a6a', backgroundColor: 'rgba(15,138,106,.12)', tension: .35, fill: true },
      { label: 'Expenses', data: monthlyExpenses, borderColor: '#c73b4a', backgroundColor: 'rgba(199,59,74,.12)', tension: .35, fill: true }
    ]
  });
  drawChart('expensePieChart', 'doughnut', {
    labels: expenseCategories,
    datasets: [{ data: categoryTotals, backgroundColor: ['#1368c4', '#0f8a6a', '#7c5cc4', '#b7791f', '#c73b4a', '#4096a6', '#617084'] }]
  });
  drawChart('savingsChart', 'bar', {
    labels,
    datasets: [{ label: 'Savings', data: savings, backgroundColor: savings.map((value) => value >= 0 ? '#0f8a6a' : '#c73b4a') }]
  });
}

function drawChart(id, type, data) {
  if (!window.Chart) return;
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), {
    type,
    data,
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: { legend: { position: 'bottom' } },
      scales: type === 'doughnut' ? undefined : { y: { beginAtZero: true } }
    }
  });
}

const formSchemas = {
  income: { title: 'Add income', collection: 'income', fields: [
    ['date', 'Date', 'date', true], ['amount', 'Amount', 'number', true], ['category', 'Category', 'select', true, incomeCategories], ['notes', 'Notes', 'textarea', false]
  ] },
  expense: { title: 'Add expense', collection: 'expenses', fields: [
    ['date', 'Date', 'date', true], ['amount', 'Amount', 'number', true], ['category', 'Category', 'select', true, expenseCategories], ['notes', 'Notes', 'textarea', false]
  ] },
  loan: { title: 'Add loan', collection: 'loans', fields: [
    ['name', 'Borrower or lender name', 'text', true], ['amount', 'Loan amount', 'number', true], ['interestRate', 'Interest rate %', 'number', false], ['dueDate', 'Due date', 'date', true], ['status', 'Status', 'select', true, ['Pending', 'Paid']]
  ] },
  lent: { title: 'Add money lent', collection: 'lent', fields: [
    ['name', 'Person name', 'text', true], ['mobile', 'Mobile number', 'tel', true], ['amount', 'Amount', 'number', true], ['dateGiven', 'Date given', 'date', true], ['expectedDate', 'Expected return date', 'date', true], ['notes', 'Notes', 'textarea', false]
  ] },
  budget: { title: 'Set budget', collection: 'budgets', fields: [
    ['month', 'Month', 'month', true], ['category', 'Category', 'select', true, expenseCategories], ['limit', 'Spending limit', 'number', true]
  ] },
  goal: { title: 'Add savings goal', collection: 'goals', fields: [
    ['name', 'Goal name', 'text', true], ['target', 'Target amount', 'number', true], ['saved', 'Amount saved', 'number', true], ['targetDate', 'Target date', 'date', true]
  ] }
};

function openModal(type, id = null) {
  currentModal = { type, id };
  const schema = formSchemas[type];
  const record = id ? state[schema.collection].find((item) => item.id === id) : {};
  $('#modalTitle').textContent = id ? schema.title.replace('Add', 'Edit').replace('Set', 'Edit') : schema.title;
  $('#entryForm').innerHTML = schema.fields.map(([name, label, inputType, required, options]) => renderField(name, label, inputType, required, options, record?.[name])).join('') +
    '<div class="form-actions"><button type="button" class="secondary-button" id="cancelForm">Cancel</button><button type="submit" class="primary-button">Save</button></div>';
  $('#cancelForm').addEventListener('click', closeModal);
  $('#entryModal').classList.add('open');
  $('#entryModal').setAttribute('aria-hidden', 'false');
  const firstInput = $('#entryForm input, #entryForm select, #entryForm textarea');
  if (firstInput) firstInput.focus();
}

function renderField(name, label, type, required, options, value) {
  const safeValue = value ?? defaultValueFor(name, type);
  const requiredText = required ? 'required' : '';
  if (type === 'select') {
    return `<label class="field"><span>${label}</span><select name="${name}" ${requiredText}>${options.map((option) => `<option value="${option}" ${option === safeValue ? 'selected' : ''}>${option}</option>`).join('')}</select></label>`;
  }
  if (type === 'textarea') {
    return `<label class="field full"><span>${label}</span><textarea name="${name}" rows="3" ${requiredText}>${escapeHtml(safeValue)}</textarea></label>`;
  }
  return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${escapeHtml(safeValue)}" ${type === 'number' ? 'min="0.01" step="0.01"' : ''} ${requiredText}></label>`;
}

function defaultValueFor(name, type) {
  if (type === 'date') return todayIso();
  if (type === 'month') return todayIso().slice(0, 7);
  if (name === 'status') return 'Pending';
  if (name === 'saved') return 0;
  return '';
}

function closeModal() {
  $('#entryModal').classList.remove('open');
  $('#entryModal').setAttribute('aria-hidden', 'true');
  currentModal = { type: null, id: null };
}

function handleFormSubmit(event) {
  event.preventDefault();
  const schema = formSchemas[currentModal.type];
  const formData = new FormData(event.currentTarget);
  const record = { id: currentModal.id || makeId() };

  for (const [name, label, type, required] of schema.fields) {
    const value = String(formData.get(name) || '').trim();
    if (required && !value) return showToast(`${label} is required`);
    if (type === 'number') {
      const number = Number(value || 0);
      if ((required || value) && number < 0) return showToast(`${label} must be positive`);
      record[name] = number;
    } else if ((type === 'date' || type === 'month') && !isValidDateInput(value, type)) {
      return showToast(`${label} must be a valid ${type}`);
    } else {
      record[name] = value;
    }
  }

  if ('amount' in record && Number(record.amount) <= 0) return showToast('Amount must be greater than zero');
  if ('limit' in record && Number(record.limit) <= 0) return showToast('Budget limit must be greater than zero');
  if ('target' in record && Number(record.target) <= 0) return showToast('Target amount must be greater than zero');

  const collection = state[schema.collection];
  const index = collection.findIndex((item) => item.id === currentModal.id);
  if (index >= 0) collection[index] = record; else collection.push(record);
  saveState();
  renderAll();
  closeModal();
  showToast('Saved successfully');
}

function deleteItem(type, id) {
  const schema = formSchemas[type];
  if (!schema) return;
  if (!confirm('Delete this record? This cannot be undone.')) return;
  state[schema.collection] = state[schema.collection].filter((item) => item.id !== id);
  saveState();
  renderAll();
  showToast('Deleted');
}

function updateStatus(collection, id, status) {
  const record = state[collection].find((item) => item.id === id);
  if (record) {
    record.status = status;
    saveState();
    renderAll();
    showToast('Status updated');
  }
}

function markReminderSeen(id) {
  if (!state.seenReminders.includes(id)) state.seenReminders.push(id);
  saveState();
  renderReminders();
}

function markAllRemindersSeen() {
  buildReminders({ includeSeen: true }).forEach((item) => {
    if (!state.seenReminders.includes(item.id)) state.seenReminders.push(item.id);
  });
  saveState();
  renderReminders();
  showToast('Reminders acknowledged');
}

function exportCsv(type) {
  const bundles = {
    income: state.income,
    expenses: state.expenses,
    loans: state.loans,
    lent: state.lent,
    budgets: state.budgets,
    goals: state.goals
  };
  if (type === 'all') {
    const combined = Object.entries(bundles).flatMap(([name, rows]) => rows.map((row) => ({ dataType: name, ...row })));
    downloadBlob(toCsv(combined), 'finora-all-data.csv', 'text/csv');
    return;
  }
  downloadBlob(toCsv(bundles[type] || []), `finora-${type}.csv`, 'text/csv');
}

function toCsv(rows) {
  if (!rows.length) return 'No records\n';
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [headers.join(','), ...rows.map((row) => headers.map((header) => csvCell(row[header])).join(','))].join('\n');
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function backupJson() {
  downloadBlob(JSON.stringify(state, null, 2), `finora-backup-${todayIso()}.json`, 'application/json');
}

function restoreJson(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const restored = JSON.parse(reader.result);
      state = { ...cloneDefaultState(), ...restored };
      saveState();
      renderAll();
      applyTheme();
      showToast('Backup restored');
    } catch (error) {
      showToast('Invalid backup file');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

function exportPdfReport() {
  const lines = [
    'Finora Personal Finance Report',
    `Generated: ${new Date().toLocaleString()}`,
    '',
    `Total income: ${plainMoney(sum(state.income))}`,
    `Total expenses: ${plainMoney(sum(state.expenses))}`,
    `Remaining balance: ${plainMoney(sum(state.income) - sum(state.expenses))}`,
    '',
    'Expense breakdown:',
    ...expenseCategories.map((category) => `${category}: ${plainMoney(sum(state.expenses.filter((item) => item.category === category)))}`),
    '',
    `Pending loans: ${state.loans.filter((item) => item.status === 'Pending').length} (${plainMoney(sum(state.loans.filter((item) => item.status === 'Pending')))})`,
    `Overdue loans: ${state.loans.filter((item) => item.status === 'Pending' && isPast(item.dueDate)).length}`,
    `Outstanding money lent: ${plainMoney(sum(state.lent.filter((item) => item.status === 'Pending')))}`,
    '',
    'Savings goals:',
    ...(state.goals.length ? state.goals.map((goal) => `${goal.name}: ${plainMoney(goal.saved)} / ${plainMoney(goal.target)}`) : ['No goals recorded'])
  ];
  downloadBlob(makeSimplePdf(lines), `finora-report-${todayIso()}.pdf`, 'application/pdf');
}

function makeSimplePdf(lines) {
  const safeLines = lines.map((line) => String(line).replace(/[()\\]/g, '\\$&'));
  const content = ['BT', '/F1 16 Tf', '50 780 Td', '(Finora Report) Tj', '/F1 10 Tf', '0 -26 Td'];
  safeLines.slice(1, 55).forEach((line) => content.push(`(${line}) Tj`, '0 -15 Td'));
  content.push('ET');
  const stream = content.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object) => { offsets.push(pdf.length); pdf += `${object}\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

function downloadBlob(content, filename, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  saveState();
  applyTheme();
}

function applyTheme() {
  document.body.classList.toggle('dark', state.settings.theme === 'dark');
  $('#themeToggle').textContent = state.settings.theme === 'dark' ? 'Light' : 'Dark';
}

function actionButtons(type, id) {
  return `<button class="tiny-button" data-edit-type="${type}" data-edit="${id}">Edit</button><button class="tiny-button danger-button" data-delete-type="${type}" data-delete="${id}">Delete</button>`;
}

function statusPill(status, overdue) {
  if (overdue) return '<span class="status danger">Overdue</span>';
  return `<span class="status ${status === 'Paid' || status === 'Returned' ? 'good' : ''}">${status}</span>`;
}

function tableEmpty(cols, text) {
  return `<tr><td colspan="${cols}" class="muted">${text}</td></tr>`;
}

function emptyState(text) {
  return `<div class="list-item"><span class="muted">${text}</span></div>`;
}

function sortByDateDesc(a, b) {
  return new Date(b.date) - new Date(a.date);
}

function isPast(date) {
  return new Date(`${date}T23:59:59`) < new Date();
}

function isValidDateInput(value, type) {
  if (!value) return false;
  if (type === 'month') return /^\d{4}-\d{2}$/.test(value) && Number(value.slice(5, 7)) >= 1 && Number(value.slice(5, 7)) <= 12;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function formatDate(date) {
  if (!date) return '';
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function plainMoney(value) {
  return `INR ${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function makeId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove('show'), 2400);
}
