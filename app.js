/* =========================================================
   LIBRARIA — app.js
   Vanilla JS that powers: live search & filter chips,
   working pagination, Add Book / Add Student / Add Librarian
   dialogs, book borrow/reserve/details/queue actions, and
   row deletion for books and students.
   No frameworks, no build step — just DOM APIs.
   ========================================================= */

document.addEventListener('DOMContentLoaded', function () {

  /* ---------- Helpers ---------- */
  function getParam(name) {
    return new URLSearchParams(window.location.search).get(name) || '';
  }

  function showToast(message) {
    var toast = document.getElementById('libToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'libToast';
      toast.className = 'toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    requestAnimationFrame(function () { toast.classList.add('show'); });
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(function () { toast.classList.remove('show'); }, 2600);
  }

  function escAttr(value) {
    return String(value).replace(/"/g, '&quot;');
  }

  /* Generic small modal opener. Returns the overlay + a close() function.
     bodyHtml / footerHtml are raw HTML strings for the modal body/footer. */
  function openModal(titleText, bodyHtml, footerHtml) {
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML =
      '<div class="modal-box">' +
        '<div class="modal-header"><h3>' + titleText + '</h3><button type="button" class="modal-close" data-close>✕</button></div>' +
        '<div class="modal-body">' + bodyHtml + '</div>' +
        (footerHtml ? '<div class="modal-footer">' + footerHtml + '</div>' : '') +
      '</div>';
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('open'); });

    function close() { overlay.classList.remove('open'); setTimeout(function () { overlay.remove(); }, 200); }
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-close]'), function (b) { b.addEventListener('click', close); });

    return { overlay: overlay, close: close };
  }

  /* Build (or rebuild) a pagination control's buttons and wire clicks.
     container      -> the .pagination element to render into
     items          -> full array of currently-matched items (after search/filter)
     pageSize       -> rows per page
     currentPageRef -> { page: N } mutable reference so state persists across rebuilds
     onRender       -> callback(pageItems) that shows the right rows for the active page */
  function paginate(container, items, pageSize, currentPageRef, onRender) {
    if (!container) { onRender(items); return; }

    var total = items.length;
    var totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (currentPageRef.page > totalPages) currentPageRef.page = totalPages;
    if (currentPageRef.page < 1) currentPageRef.page = 1;
    var page = currentPageRef.page;

    var start = (page - 1) * pageSize;
    var pageItems = items.slice(start, start + pageSize);
    onRender(pageItems);

    var pages = [];
    var addPage = function (p) { if (pages.indexOf(p) === -1 && p >= 1 && p <= totalPages) pages.push(p); };
    addPage(1);
    addPage(page - 1);
    addPage(page);
    addPage(page + 1);
    addPage(totalPages);
    pages.sort(function (a, b) { return a - b; });

    container.innerHTML = '';

    var prevBtn = document.createElement('button');
    prevBtn.textContent = '‹';
    prevBtn.disabled = page <= 1;
    prevBtn.addEventListener('click', function () {
      currentPageRef.page = Math.max(1, page - 1);
      paginate(container, items, pageSize, currentPageRef, onRender);
    });
    container.appendChild(prevBtn);

    var lastAdded = 0;
    pages.forEach(function (p) {
      if (lastAdded && p - lastAdded > 1) {
        var dots = document.createElement('button');
        dots.textContent = '…';
        dots.disabled = true;
        dots.style.cursor = 'default';
        container.appendChild(dots);
      }
      var btn = document.createElement('button');
      btn.textContent = p;
      if (p === page) btn.classList.add('active');
      btn.addEventListener('click', function () {
        currentPageRef.page = p;
        paginate(container, items, pageSize, currentPageRef, onRender);
      });
      container.appendChild(btn);
      lastAdded = p;
    });

    var nextBtn = document.createElement('button');
    nextBtn.textContent = '›';
    nextBtn.disabled = page >= totalPages;
    nextBtn.addEventListener('click', function () {
      currentPageRef.page = Math.min(totalPages, page + 1);
      paginate(container, items, pageSize, currentPageRef, onRender);
    });
    container.appendChild(nextBtn);
  }

  /* =========================================================
     1. BOOKS PAGE — search box + status chips + category chips
        + working pagination on the table + Add Book modal
        + Borrow / Reserve / Details / View Queue actions
        + Delete book (table row + matching grid card)
     ========================================================= */
  var bookSearch = document.getElementById('bookSearch');
  if (bookSearch) {
    var bookGrid = document.getElementById('bookGrid');
    var bookTableBody = document.getElementById('bookTableBody');
    var bookGridNoResults = document.getElementById('bookGridNoResults');
    var bookNoResultsRow = document.getElementById('bookNoResults');
    var bookResultCount = document.getElementById('bookResultCount');
    var bookPagination = document.getElementById('bookPagination');
    var statusChips = document.querySelectorAll('.chip-filter[data-status]');
    var categoryChips = document.querySelectorAll('.chip-filter[data-category]');
    var PAGE_SIZE = 5;

    var state = { query: '', status: 'all', category: 'all' };
    var pageRef = { page: 1 };

    var urlQuery = getParam('q');
    if (urlQuery) {
      bookSearch.value = urlQuery;
      state.query = urlQuery.toLowerCase().trim();
    }

    function getBookCards() { return Array.prototype.slice.call(bookGrid.querySelectorAll('.book-card')); }
    function getBookRows() { return Array.prototype.slice.call(bookTableBody.querySelectorAll('tr[data-title]')); }

    function matches(item) {
      var title = (item.getAttribute('data-title') || '').toLowerCase();
      var author = (item.getAttribute('data-author') || '').toLowerCase();
      var category = (item.getAttribute('data-category') || '').toLowerCase();
      var status = (item.getAttribute('data-status') || '').toLowerCase();

      var queryMatch = !state.query || title.indexOf(state.query) !== -1 || author.indexOf(state.query) !== -1 || category.indexOf(state.query) !== -1;
      var statusMatch = state.status === 'all' || status === state.status;
      var categoryMatch = state.category === 'all' || category === state.category;

      return queryMatch && statusMatch && categoryMatch;
    }

    function render(resetPage) {
      if (resetPage) pageRef.page = 1;

      var cards = getBookCards();
      var visibleCards = 0;
      cards.forEach(function (card) {
        var show = matches(card);
        card.style.display = show ? '' : 'none';
        if (show) visibleCards++;
      });
      if (bookGridNoResults) bookGridNoResults.style.display = (cards.length && visibleCards === 0) ? '' : 'none';

      var allRows = getBookRows();
      var matchedRows = allRows.filter(matches);

      allRows.forEach(function (row) { row.style.display = 'none'; });

      paginate(bookPagination, matchedRows, PAGE_SIZE, pageRef, function (pageRows) {
        pageRows.forEach(function (row) { row.style.display = ''; });
        if (bookNoResultsRow) bookNoResultsRow.style.display = matchedRows.length === 0 ? '' : 'none';
      });

      if (bookResultCount) {
        if (state.query || state.status !== 'all' || state.category !== 'all') {
          bookResultCount.textContent = visibleCards + ' book' + (visibleCards === 1 ? '' : 's') + ' found';
        } else {
          bookResultCount.textContent = '';
        }
      }
    }

    bookSearch.addEventListener('input', function () {
      state.query = bookSearch.value.toLowerCase().trim();
      render(true);
    });

    statusChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        statusChips.forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        state.status = chip.getAttribute('data-status');
        render(true);
      });
    });

    categoryChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var alreadyActive = chip.classList.contains('active');
        categoryChips.forEach(function (c) { c.classList.remove('active'); });
        if (alreadyActive) {
          state.category = 'all';
        } else {
          chip.classList.add('active');
          state.category = chip.getAttribute('data-category');
        }
        render(true);
      });
    });

    render(false);

    /* ---------- Add Book modal ---------- */
    var addBookBtn = document.getElementById('addBookBtn');
    var bookGradients = ['var(--grad-primary)', 'var(--grad-cool)', 'var(--grad-warm)', 'var(--grad-fresh)', 'linear-gradient(135deg,#7C3AED,#EC4899)', 'linear-gradient(135deg,#2563EB,#1E293B)'];
    var bookGradientIndex = 0;

    function openAddBookModal() {
      var overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML =
        '<div class="modal-box">' +
          '<div class="modal-header"><h3>Add New Book</h3><button type="button" class="modal-close" data-close>✕</button></div>' +
          '<form id="addBookForm">' +
            '<div class="modal-body">' +
              '<div class="form-group"><label>Title</label><input required type="text" class="input" name="title" placeholder="e.g. The Midnight Library"></div>' +
              '<div class="form-grid">' +
                '<div class="form-group"><label>Author</label><input required type="text" class="input" name="author" placeholder="Author name"></div>' +
                '<div class="form-group"><label>Category</label><input required type="text" class="input" name="category" placeholder="e.g. Fiction"></div>' +
                '<div class="form-group"><label>ISBN</label><input type="text" class="input" name="isbn" placeholder="978-..."></div>' +
                '<div class="form-group"><label>Copies</label><input type="number" min="0" class="input" name="copies" value="1"></div>' +
              '</div>' +
              '<div class="form-group"><label>Status</label>' +
                '<select class="input" name="status">' +
                  '<option value="available">Available</option>' +
                  '<option value="borrowed">Borrowed</option>' +
                  '<option value="reserved">Reserved</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="modal-footer"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn btn-primary">Add Book</button></div>' +
          '</form>' +
        '</div>';
      document.body.appendChild(overlay);
      requestAnimationFrame(function () { overlay.classList.add('open'); });

      function close() { overlay.classList.remove('open'); setTimeout(function () { overlay.remove(); }, 200); }
      overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
      Array.prototype.forEach.call(overlay.querySelectorAll('[data-close]'), function (b) { b.addEventListener('click', close); });

      overlay.querySelector('#addBookForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.target;
        var title = f.title.value.trim();
        var author = f.author.value.trim();
        var category = f.category.value.trim();
        var isbn = f.isbn.value.trim() || '—';
        var copies = f.copies.value || '0';
        var status = f.status.value;
        var statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
        var badgeClass = status === 'available' ? 'badge-green' : (status === 'borrowed' ? 'badge-red' : 'badge-yellow');
        var coverColorHex = status === 'available' ? 'var(--accent-emerald)' : (status === 'borrowed' ? 'var(--danger)' : 'var(--warning)');
        var gradient = bookGradients[bookGradientIndex % bookGradients.length];
        bookGradientIndex++;

        var card = document.createElement('div');
        card.className = 'card book-card';
        card.setAttribute('data-title', title.toLowerCase());
        card.setAttribute('data-author', author.toLowerCase());
        card.setAttribute('data-category', category.toLowerCase());
        card.setAttribute('data-status', status);
        var actionsHtml = status === 'available'
          ? '<a class="btn btn-primary">Borrow</a><a class="btn btn-outline">Details</a>'
          : (status === 'borrowed' ? '<a class="btn btn-outline btn-block">Reserve</a>' : '<a class="btn btn-outline btn-block">View Queue</a>');
        card.innerHTML =
          '<div class="book-cover" style="background:' + gradient + ';">' +
            '<span class="book-availability" style="background:' + coverColorHex + '; color:#fff;">' + statusLabel + '</span>' +
            '<span class="cover-title">' + title + '</span>' +
          '</div>' +
          '<div class="book-body">' +
            '<span class="book-author">' + author + '</span>' +
            '<span class="book-cat">' + category + '</span>' +
            '<div class="book-rating">⭐ — <span class="num">(new)</span></div>' +
            '<p class="book-desc">Recently added to the catalogue.</p>' +
            '<div class="book-actions">' + actionsHtml + '</div>' +
          '</div>';
        bookGrid.prepend(card);

        var row = document.createElement('tr');
        row.setAttribute('data-title', title.toLowerCase());
        row.setAttribute('data-author', author.toLowerCase());
        row.setAttribute('data-category', category.toLowerCase());
        row.setAttribute('data-status', status);
        row.innerHTML =
          '<td>' + title + '</td><td>' + author + '</td><td>' + category + '</td><td>' + isbn + '</td>' +
          '<td><span class="badge ' + badgeClass + '">' + statusLabel + '</span></td><td>' + copies + '</td>' +
          '<td class="table-actions"><button>✎</button><button>🗑</button></td>';
        bookTableBody.prepend(row);

        close();
        state.query = ''; bookSearch.value = ''; state.status = 'all'; state.category = 'all';
        statusChips.forEach(function (c) { c.classList.toggle('active', c.getAttribute('data-status') === 'all'); });
        categoryChips.forEach(function (c) { c.classList.remove('active'); });
        render(true);
        showToast('✅ "' + title + '" added to the catalogue');
      });
    }

    if (addBookBtn) {
      addBookBtn.addEventListener('click', function (e) { e.preventDefault(); openAddBookModal(); });
    }

    /* ---------- Reservation queues (in-memory, per book title) ---------- */
    var reservationQueues = {
      'rich dad poor dad': ['Priya Nair', 'Karan Bose', 'Sneha Iyer'],
      'harry potter chamber of secrets': ['Meher Das', 'Rohan Mehta']
    };

    function getQueueFor(titleKey) {
      if (!reservationQueues[titleKey]) reservationQueues[titleKey] = [];
      return reservationQueues[titleKey];
    }

    /* ---------- Card action helpers ---------- */
    function findTableRowByTitle(titleKey) {
      return bookTableBody.querySelector('tr[data-title="' + titleKey.replace(/"/g, '\\"') + '"]');
    }

    function setCardStatus(card, status) {
      var statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
      var badgeBg = status === 'available' ? 'var(--accent-emerald)' : (status === 'borrowed' ? 'var(--danger)' : 'var(--warning)');
      var badgeColor = status === 'reserved' ? '#7c4a03' : '#fff';
      card.setAttribute('data-status', status);
      var availEl = card.querySelector('.book-availability');
      if (availEl) {
        availEl.textContent = statusLabel;
        availEl.style.background = badgeBg;
        availEl.style.color = badgeColor;
      }
      var actionsEl = card.querySelector('.book-actions');
      if (actionsEl) {
        if (status === 'available') {
          actionsEl.innerHTML = '<a class="btn btn-primary">Borrow</a><a class="btn btn-outline">Details</a>';
        } else if (status === 'borrowed') {
          actionsEl.innerHTML = '<a class="btn btn-outline btn-block">Reserve</a>';
        } else {
          actionsEl.innerHTML = '<a class="btn btn-outline btn-block">View Queue</a>';
        }
      }

      var titleKey = card.getAttribute('data-title');
      var row = findTableRowByTitle(titleKey);
      if (row) {
        row.setAttribute('data-status', status);
        var rowBadge = row.querySelector('.badge');
        if (rowBadge) {
          rowBadge.className = 'badge ' + (status === 'available' ? 'badge-green' : (status === 'borrowed' ? 'badge-red' : 'badge-yellow'));
          rowBadge.textContent = statusLabel;
        }
      }
    }

    function openBookDetailsModal(card) {
      var title = card.querySelector('.cover-title') ? card.querySelector('.cover-title').textContent : (card.getAttribute('data-title') || '');
      var author = card.querySelector('.book-author') ? card.querySelector('.book-author').textContent : '';
      var category = card.querySelector('.book-cat') ? card.querySelector('.book-cat').textContent : '';
      var rating = card.querySelector('.book-rating') ? card.querySelector('.book-rating').textContent.trim() : '—';
      var desc = card.querySelector('.book-desc') ? card.querySelector('.book-desc').textContent : '';
      var status = card.getAttribute('data-status') || '';
      var statusLabel = status.charAt(0).toUpperCase() + status.slice(1);

      var row = findTableRowByTitle(card.getAttribute('data-title'));
      var isbn = row && row.children[3] ? row.children[3].textContent : '—';
      var copies = row && row.children[5] ? row.children[5].textContent : '—';

      var body =
        '<div class="grid-2" style="font-size:13px; gap:12px; margin-bottom:16px;">' +
          '<div><span class="text-muted">Author</span><br><strong>' + author + '</strong></div>' +
          '<div><span class="text-muted">Category</span><br><strong>' + category + '</strong></div>' +
          '<div><span class="text-muted">ISBN</span><br><strong>' + isbn + '</strong></div>' +
          '<div><span class="text-muted">Copies Available</span><br><strong>' + copies + '</strong></div>' +
          '<div><span class="text-muted">Rating</span><br><strong>' + rating + '</strong></div>' +
          '<div><span class="text-muted">Status</span><br><strong>' + statusLabel + '</strong></div>' +
        '</div>' +
        '<p style="font-size:14px;">' + desc + '</p>';

      openModal(title, body, '<button type="button" class="btn btn-outline" data-close>Close</button>');
    }

    function openBorrowModal(card) {
      var title = card.querySelector('.cover-title') ? card.querySelector('.cover-title').textContent : (card.getAttribute('data-title') || '');
      var due = new Date();
      due.setDate(due.getDate() + 14);
      var dueStr = due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

      var body = '<p style="font-size:14px;">Borrow <strong>' + title + '</strong>? It will be due back on <strong>' + dueStr + '</strong>.</p>';
      var m = openModal('Confirm Borrow', body,
        '<button type="button" class="btn btn-outline" data-close>Cancel</button>' +
        '<button type="button" class="btn btn-primary" id="confirmBorrowBtn">Confirm Borrow</button>');

      m.overlay.querySelector('#confirmBorrowBtn').addEventListener('click', function () {
        setCardStatus(card, 'borrowed');
        m.close();
        render(false);
        showToast('📗 You borrowed "' + title + '" · due ' + dueStr);
      });
    }

    function openReserveModal(card) {
      var title = card.querySelector('.cover-title') ? card.querySelector('.cover-title').textContent : (card.getAttribute('data-title') || '');
      var titleKey = card.getAttribute('data-title');
      var queue = getQueueFor(titleKey);

      var body = '<p style="font-size:14px;">"' + title + '" is currently borrowed. Join the reservation queue to be notified when it\'s returned?</p>' +
        (queue.length ? '<p style="font-size:13px; margin-top:10px;" class="text-muted">' + queue.length + ' ' + (queue.length === 1 ? 'person is' : 'people are') + ' already waiting.</p>' : '');

      var m = openModal('Reserve This Book', body,
        '<button type="button" class="btn btn-outline" data-close>Cancel</button>' +
        '<button type="button" class="btn btn-primary" id="confirmReserveBtn">Join Queue</button>');

      m.overlay.querySelector('#confirmReserveBtn').addEventListener('click', function () {
        queue.push('You');
        m.close();
        showToast('🕒 Added to the queue for "' + title + '" · position ' + queue.length);
      });
    }

    function openQueueModal(card) {
      var title = card.querySelector('.cover-title') ? card.querySelector('.cover-title').textContent : (card.getAttribute('data-title') || '');
      var titleKey = card.getAttribute('data-title');
      var queue = getQueueFor(titleKey);

      var listHtml = queue.length
        ? '<ol style="padding-left:20px; font-size:14px; display:flex; flex-direction:column; gap:8px;">' +
            queue.map(function (name, i) { return '<li>' + name + (i === 0 ? ' <span class="badge badge-blue" style="margin-left:6px;">Next</span>' : '') + '</li>'; }).join('') +
          '</ol>'
        : '<p style="font-size:14px;" class="text-muted">No one is currently waiting for this title.</p>';

      var body = '<p style="font-size:13px; margin-bottom:12px;" class="text-muted">Reservation queue for <strong>' + title + '</strong></p>' + listHtml;
      var m = openModal('Reservation Queue', body,
        '<button type="button" class="btn btn-outline" data-close>Close</button>' +
        '<button type="button" class="btn btn-primary" id="joinQueueBtn">Join Queue</button>');

      m.overlay.querySelector('#joinQueueBtn').addEventListener('click', function () {
        queue.push('You');
        m.close();
        showToast('🕒 Added to the queue for "' + title + '" · position ' + queue.length);
      });
    }

    /* Delegate clicks on the grid for Borrow / Details / Reserve / View Queue */
    bookGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('a.btn');
      if (!btn) return;
      var card = btn.closest('.book-card');
      if (!card) return;
      e.preventDefault();
      var label = btn.textContent.trim();
      if (label === 'Details') openBookDetailsModal(card);
      else if (label === 'Borrow') openBorrowModal(card);
      else if (label === 'Reserve') openReserveModal(card);
      else if (label === 'View Queue') openQueueModal(card);
    });

    /* Delegate clicks on the table for Delete (and a placeholder for Edit) */
    bookTableBody.addEventListener('click', function (e) {
      var btn = e.target.closest('button');
      if (!btn) return;
      var row = btn.closest('tr');
      if (!row || !row.hasAttribute('data-title')) return;

      var label = btn.textContent.trim();
      if (label === '🗑') {
        var titleText = row.children[0] ? row.children[0].textContent.trim() : 'this book';
        if (window.confirm('Delete "' + titleText + '" from the catalogue? This cannot be undone.')) {
          var titleKey = row.getAttribute('data-title');
          row.remove();
          var card = bookGrid.querySelector('.book-card[data-title="' + titleKey.replace(/"/g, '\\"') + '"]');
          if (card) card.remove();
          render(true);
          showToast('🗑️ "' + titleText + '" removed from the catalogue');
        }
      } else if (label === '✎') {
        showToast('✎ Editing books is coming soon');
      }
    });
  }

  /* =========================================================
     2. STUDENTS PAGE — search box + status chips + pagination
        + Add Student modal + Delete student
     ========================================================= */
  var studentSearch = document.querySelector('.field-search input[placeholder="Search students..."]');
  if (studentSearch) {
    var studentTableBody = document.getElementById('studentTableBody');
    var studentPagination = document.getElementById('studentPagination');
    var studentChips = studentSearch.closest('.table-toolbar').querySelectorAll('.chip-filter');
    var STUDENT_PAGE_SIZE = 5;
    var studentStatus = 'all';
    var studentPageRef = { page: 1 };

    var studentNoResultsRow = document.createElement('tr');
    studentNoResultsRow.id = 'studentNoResults';
    studentNoResultsRow.style.display = 'none';

    function getStudentRows() {
      return Array.prototype.slice.call(studentTableBody.querySelectorAll('tr')).filter(function (r) { return r.id !== 'studentNoResults'; });
    }

    function studentMatches(row) {
      var text = row.textContent.toLowerCase();
      var query = studentSearch.value.toLowerCase().trim();
      var queryMatch = !query || text.indexOf(query) !== -1;

      var statusBadge = row.querySelector('.badge');
      var status = statusBadge ? statusBadge.textContent.toLowerCase().trim() : '';
      var statusMatch = studentStatus === 'all' || status === studentStatus;

      return queryMatch && statusMatch;
    }

    function renderStudents(resetPage) {
      if (resetPage) studentPageRef.page = 1;

      var allRows = getStudentRows();
      var colCount = allRows[0] ? allRows[0].children.length : 9;
      studentNoResultsRow.innerHTML = '<td colspan="' + colCount + '" style="text-align:center; padding:40px; color:var(--text-soft);">No students match your search.</td>';
      if (!studentNoResultsRow.parentNode) studentTableBody.appendChild(studentNoResultsRow);

      var matchedRows = allRows.filter(studentMatches);
      allRows.forEach(function (row) { row.style.display = 'none'; });

      paginate(studentPagination, matchedRows, STUDENT_PAGE_SIZE, studentPageRef, function (pageRows) {
        pageRows.forEach(function (row) { row.style.display = ''; });
        studentNoResultsRow.style.display = matchedRows.length === 0 ? '' : 'none';
      });
    }

    studentSearch.addEventListener('input', function () { renderStudents(true); });

    studentChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        studentChips.forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        studentStatus = chip.textContent.toLowerCase().trim();
        renderStudents(true);
      });
    });

    renderStudents(false);

    /* ---------- Add Student modal ---------- */
    var addStudentBtn = document.getElementById('addStudentBtn');
    var studentGradients = ['var(--grad-primary)', 'var(--grad-warm)', 'var(--grad-cool)', 'var(--grad-fresh)', 'linear-gradient(135deg,#7C3AED,#EC4899)', 'linear-gradient(135deg,#06B6D4,#10B981)'];
    var studentGradientIndex = 0;

    function initialsOf(name) {
      var parts = name.trim().split(/\s+/);
      return ((parts[0] || '')[0] || '').toUpperCase() + ((parts[1] || '')[0] || '').toUpperCase();
    }

    function openAddStudentModal() {
      var overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML =
        '<div class="modal-box">' +
          '<div class="modal-header"><h3>Add New Student</h3><button type="button" class="modal-close" data-close>✕</button></div>' +
          '<form id="addStudentForm">' +
            '<div class="modal-body">' +
              '<div class="form-group"><label>Full Name</label><input required type="text" class="input" name="name" placeholder="e.g. Neha Kapoor"></div>' +
              '<div class="form-grid">' +
                '<div class="form-group"><label>Roll Number</label><input required type="text" class="input" name="roll" placeholder="CS-2xxx"></div>' +
                '<div class="form-group"><label>Department</label><input required type="text" class="input" name="department" placeholder="e.g. Computer Science"></div>' +
                '<div class="form-group"><label>Email</label><input type="email" class="input" name="email" placeholder="name@edu.in"></div>' +
                '<div class="form-group"><label>Phone</label><input type="text" class="input" name="phone" placeholder="+91 ..."></div>' +
                '<div class="form-group"><label>Borrowed Books</label><input type="number" min="0" class="input" name="borrowed" value="0"></div>' +
                '<div class="form-group"><label>Fine (₹)</label><input type="number" min="0" class="input" name="fine" value="0"></div>' +
              '</div>' +
              '<div class="form-group"><label>Status</label>' +
                '<select class="input" name="status">' +
                  '<option value="active">Active</option>' +
                  '<option value="fine due">Fine Due</option>' +
                  '<option value="suspended">Suspended</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="modal-footer"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn btn-primary">Add Student</button></div>' +
          '</form>' +
        '</div>';
      document.body.appendChild(overlay);
      requestAnimationFrame(function () { overlay.classList.add('open'); });

      function close() { overlay.classList.remove('open'); setTimeout(function () { overlay.remove(); }, 200); }
      overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
      Array.prototype.forEach.call(overlay.querySelectorAll('[data-close]'), function (b) { b.addEventListener('click', close); });

      overlay.querySelector('#addStudentForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.target;
        var name = f.name.value.trim();
        var roll = f.roll.value.trim();
        var department = f.department.value.trim();
        var email = f.email.value.trim() || '—';
        var phone = f.phone.value.trim() || '—';
        var borrowed = f.borrowed.value || '0';
        var fine = f.fine.value || '0';
        var status = f.status.value;
        var statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
        var badgeClass = status === 'active' ? 'badge-green' : (status === 'fine due' ? 'badge-yellow' : 'badge-red');
        var gradient = studentGradients[studentGradientIndex % studentGradients.length];
        studentGradientIndex++;

        var row = document.createElement('tr');
        row.innerHTML =
          '<td><div class="row-person"><div class="avatar" style="width:38px;height:38px;background:' + gradient + ';font-size:12px;">' + initialsOf(name) + '</div><div><strong>' + name + '</strong><span>' + department + '</span></div></div></td>' +
          '<td>' + roll + '</td><td>' + department + '</td><td>' + email + '</td><td>' + phone + '</td><td>' + borrowed + '</td><td>₹' + fine + '</td>' +
          '<td><span class="badge ' + badgeClass + '">' + statusLabel + '</span></td>' +
          '<td class="table-actions"><button>✎</button><button>🗑</button></td>';
        studentTableBody.prepend(row);

        close();
        studentSearch.value = ''; studentStatus = 'all';
        studentChips.forEach(function (c) { c.classList.toggle('active', c.textContent.trim() === 'All'); });
        renderStudents(true);
        showToast('✅ "' + name + '" added to student records');
      });
    }

    if (addStudentBtn) {
      addStudentBtn.addEventListener('click', function (e) { e.preventDefault(); openAddStudentModal(); });
    }

    /* ---------- Delete student (works for original rows and newly-added ones) ---------- */
    studentTableBody.addEventListener('click', function (e) {
      var btn = e.target.closest('button');
      if (!btn) return;
      var row = btn.closest('tr');
      if (!row || row.id === 'studentNoResults') return;

      var label = btn.textContent.trim();
      if (label === '🗑') {
        var nameEl = row.querySelector('strong');
        var name = nameEl ? nameEl.textContent.trim() : 'this student';
        if (window.confirm('Delete "' + name + '" from student records? This cannot be undone.')) {
          row.remove();
          renderStudents(true);
          showToast('🗑️ "' + name + '" removed from student records');
        }
      } else if (label === '✎') {
        showToast('✎ Editing students is coming soon');
      }
    });
  }

  /* =========================================================
     3. LIBRARIANS PAGE — Add Librarian modal
     ========================================================= */
  var addLibrarianBtn = document.getElementById('addLibrarianBtn');
  if (addLibrarianBtn) {
    var librarianGrid = document.querySelector('.page-wrap .books-grid');
    var librarianGradients = ['var(--grad-primary)', 'var(--grad-warm)', 'var(--grad-cool)', 'var(--grad-fresh)', 'linear-gradient(135deg,#7C3AED,#EC4899)', 'linear-gradient(135deg,#06B6D4,#2563EB)'];
    var librarianGradientIndex = 0;

    function librarianInitialsOf(name) {
      var parts = name.trim().split(/\s+/);
      return ((parts[0] || '')[0] || '').toUpperCase() + ((parts[1] || '')[0] || '').toUpperCase();
    }

    function openAddLibrarianModal() {
      var overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML =
        '<div class="modal-box">' +
          '<div class="modal-header"><h3>Add New Librarian</h3><button type="button" class="modal-close" data-close>✕</button></div>' +
          '<form id="addLibrarianForm">' +
            '<div class="modal-body">' +
              '<div class="form-group"><label>Full Name</label><input required type="text" class="input" name="name" placeholder="e.g. Neha Kapoor"></div>' +
              '<div class="form-grid">' +
                '<div class="form-group"><label>Position</label><input required type="text" class="input" name="position" placeholder="e.g. Reference Desk"></div>' +
                '<div class="form-group"><label>Experience (years)</label><input type="number" min="0" class="input" name="experience" value="1"></div>' +
                '<div class="form-group"><label>Shift</label>' +
                  '<select class="input" name="shift">' +
                    '<option value="Morning">Morning</option>' +
                    '<option value="Evening">Evening</option>' +
                  '</select>' +
                '</div>' +
                '<div class="form-group"><label>Phone</label><input type="text" class="input" name="phone" placeholder="+91 ..."></div>' +
              '</div>' +
              '<div class="form-group"><label>Status</label>' +
                '<select class="input" name="status">' +
                  '<option value="On Duty">On Duty</option>' +
                  '<option value="On Leave">On Leave</option>' +
                  '<option value="Off Duty">Off Duty</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="modal-footer"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn btn-primary">Add Librarian</button></div>' +
          '</form>' +
        '</div>';
      document.body.appendChild(overlay);
      requestAnimationFrame(function () { overlay.classList.add('open'); });

      function close() { overlay.classList.remove('open'); setTimeout(function () { overlay.remove(); }, 200); }
      overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
      Array.prototype.forEach.call(overlay.querySelectorAll('[data-close]'), function (b) { b.addEventListener('click', close); });

      overlay.querySelector('#addLibrarianForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.target;
        var name = f.name.value.trim();
        var position = f.position.value.trim();
        var experience = f.experience.value || '0';
        var shift = f.shift.value;
        var phone = f.phone.value.trim() || '—';
        var status = f.status.value;
        var badgeClass = status === 'On Duty' ? 'badge-green' : (status === 'On Leave' ? 'badge-yellow' : 'badge-red');
        var gradient = librarianGradients[librarianGradientIndex % librarianGradients.length];
        librarianGradientIndex++;

        var card = document.createElement('div');
        card.className = 'card card-pad';
        card.style.textAlign = 'center';
        card.innerHTML =
          '<div class="avatar" style="width:76px;height:76px;background:' + gradient + ';font-size:26px;margin:0 auto 14px;">' + librarianInitialsOf(name) + '</div>' +
          '<h3 style="margin-bottom:2px;">' + name + '</h3>' +
          '<p style="margin-bottom:14px; font-size:13px;">' + position + '</p>' +
          '<div class="grid-2" style="text-align:left; font-size:13px; gap:10px; margin-bottom:14px;">' +
            '<div><span class="text-muted">Experience</span><br><strong>' + experience + ' years</strong></div>' +
            '<div><span class="text-muted">Shift</span><br><strong>' + shift + '</strong></div>' +
          '</div>' +
          '<p style="font-size:13px; margin-bottom:14px;">📞 ' + phone + '</p>' +
          '<span class="badge ' + badgeClass + '">' + status + '</span>';

        if (librarianGrid) librarianGrid.prepend(card);

        close();
        showToast('✅ "' + name + '" added to librarian staff');
      });
    }

    addLibrarianBtn.addEventListener('click', function (e) { e.preventDefault(); openAddLibrarianModal(); });
  }

  /* =========================================================
     4. HOMEPAGE HERO SEARCH — send the query to the books page
     ========================================================= */
  var heroSearchInput = document.querySelector('.hero-search input');
  if (heroSearchInput) {
    var heroSearchBtn = heroSearchInput.parentElement.querySelector('button');
    function goToBooks() {
      var q = heroSearchInput.value.trim();
      window.location.href = 'books.html' + (q ? ('?q=' + encodeURIComponent(q)) : '');
    }
    if (heroSearchBtn) heroSearchBtn.addEventListener('click', goToBooks);
    heroSearchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') goToBooks();
    });
  }

  /* =========================================================
     5. TOP BAR SEARCH (admin pages) — jump to Books with query
     ========================================================= */
  var topbarSearchInput = document.querySelector('.topbar-search input');
  if (topbarSearchInput) {
    topbarSearchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var q = topbarSearchInput.value.trim();
        window.location.href = 'books.html' + (q ? ('?q=' + encodeURIComponent(q)) : '');
      }
    });
  }

  /* =========================================================
     6. Mobile sidebar toggle (if a hamburger button exists)
     ========================================================= */
  var sidebarToggle = document.getElementById('sidebarToggle');
  var sidebar = document.getElementById('sidebar');
  if (sidebarToggle && sidebar) {
    sidebarToggle.addEventListener('click', function () {
      sidebar.classList.toggle('open');
    });
  }

});
