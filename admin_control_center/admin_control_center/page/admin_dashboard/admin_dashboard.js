// admin_control_center/page/admin_dashboard/admin_dashboard.js

frappe.pages['admin-dashboard'].on_page_load = function(wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Admin Dashboard',
        single_column: true
    });

    // Load HTML content
    $(frappe.render_template("admin_dashboard")).appendTo(page.body);

    // --- State ---
    let users = [];
    let currentFilter = 'all';
    let searchQuery = '';

    // --- DOM refs ---
    const $tbody = $('#user-table-body');
    const $search = $('#search-input');
    const $total = $('#total-users');
    const $active = $('#active-users');
    const $offline = $('#offline-users');
    const $onlineCount = $('#online-count');

    // --- API calls ---
    function loadUsers() {
        frappe.call({
            method: 'admin_control_center.api.get_user_activity_list',
            callback: function(r) {
                if (r.message) {
                    users = r.message;
                    render();
                }
            },
            error: function(err) {
                frappe.msgprint(__('Failed to load users.'));
            }
        });
    }

    // --- Render table ---
    function render() {
        let filtered = users.filter(u => {
            const matchSearch = u.full_name.toLowerCase().includes(searchQuery) ||
                                u.name.toLowerCase().includes(searchQuery);
            if (currentFilter === 'online') return matchSearch && u.is_online;
            if (currentFilter === 'offline') return matchSearch && !u.is_online;
            return matchSearch;
        });

        // Update stats
        const total = users.length;
        const active = users.filter(u => u.is_online).length;
        $total.text(total);
        $active.text(active);
        $offline.text(total - active);
        $onlineCount.text(active);

        // Build rows
        if (filtered.length === 0) {
            $tbody.html('<tr><td colspan="6" class="text-center text-muted">No users found.</td></tr>');
            return;
        }

        let html = '';
        filtered.forEach(u => {
            const statusBadge = u.is_online ?
                '<span class="indicator green">Active Now</span>' :
                '<span class="indicator gray">Logged Out</span>';
            const lastLogin = u.last_login ? frappe.datetime.str_to_user(u.last_login) : 'Never';

            html += `
                <tr>
                    <td>
                        <div class="flex items-center">
                            <span class="avatar avatar-small" style="margin-right: 8px;">
                                <img src="${u.user_image || '/assets/frappe/images/avatar.png'}" />
                            </span>
                            <div>
                                <div class="font-semibold">${u.full_name}</div>
                                <div class="text-muted small">${u.name}</div>
                            </div>
                        </div>
                    </td>
                    <td>${statusBadge}</td>
                    <td>${u.role_profile || 'Standard User'}</td>
                    <td>${u.last_ip}</td>
                    <td>${lastLogin}</td>
                    <td>
                        ${u.is_online ? `<button class="btn btn-danger btn-xs force-logout" data-user="${u.name}" style="margin-right: 4px;">Force Logout</button>` : ''}
                        <button class="btn btn-default btn-xs reset-password" data-user="${u.name}">Reset Password</button>
                    </td>
                </tr>
            `;
        });
        $tbody.html(html);

        // Attach events to action buttons
        $tbody.find('.force-logout').on('click', function() {
            const user = $(this).data('user');
            confirmForceLogout(user);
        });
        $tbody.find('.reset-password').on('click', function() {
            const user = $(this).data('user');
            confirmResetPassword(user);
        });
    }

    // --- Real-time listeners ---
    frappe.realtime.on('admin_broadcast', function(data) {
        console.log('Broadcast received:', data); // debug
        frappe.msgprint({
            title: data.title || 'Broadcast',
            message: data.content,
            indicator: 'blue'
        });
    });

    frappe.realtime.on('force_logout', function(data) {
        console.log('Force logout event received:', data); // debug
        frappe.msgprint({
            title: 'Logged Out',
            message: data.reason || 'Your session was terminated by an Administrator.',
            indicator: 'red'
        });
        setTimeout(() => {
            window.location.href = '/login';
        }, 2000);
    });

    // --- Actions ---
    function confirmForceLogout(user) {
        frappe.confirm(
            __('Are you sure you want to forcibly logout {0}?', [user]),
            function() {
                frappe.call({
                    method: 'admin_control_center.api.force_logout_user',
                    args: { user_id: user },
                    callback: function(r) {
                        if (r.message && r.message.status === 'success') {
                                                   frappe.msgprint(__('Force logout initiated.'));
                        // Wait a moment for the server to fully process
                        setTimeout(function() {
                            loadUsers(); // refresh list
                        }, 500);

                        }
                    }
                });
            }
        );
    }

    function confirmResetPassword(user) {
        frappe.confirm(
            __('Send a password reset email link to {0}?', [user]),
            function() {
                frappe.call({
                    method: 'admin_control_center.api.trigger_password_reset',
                    args: { user_id: user },
                    callback: function(r) {
                        if (r.message && r.message.status === 'success') {
                            frappe.msgprint(__('Reset link sent to {0}', [user]));
                        }
                    }
                });
            }
        );
    }

    // --- Broadcast dialog ---
    function openBroadcastDialog() {
        const d = new frappe.ui.Dialog({
            title: 'Broadcast Real-Time Alert',
            fields: [
                {
                    fieldname: 'title',
                    label: 'Alert Title',
                    fieldtype: 'Data',
                    default: 'Admin Broadcast',
                    reqd: 1
                },
                {
                    fieldname: 'message',
                    label: 'Message Content',
                    fieldtype: 'Text',
                    placeholder: 'Enter message to display across active user sessions...',
                    reqd: 1
                }
            ],
            primary_action_label: 'Send Broadcast',
            primary_action: function(values) {
                frappe.call({
                    method: 'admin_control_center.api.broadcast_live_message',
                    args: { data: values }, // pass the whole object
                    callback: function(r) {
                        if (r.message && r.message.status === 'success') {
                            d.hide();
                            frappe.msgprint(__('Broadcast sent successfully.'));
                        }
                    }
                });
            }
        });
        d.show();
    }

    // --- Event bindings ---
    $('#refresh-btn').on('click', loadUsers);
    $('#broadcast-btn').on('click', openBroadcastDialog);

    $search.on('keyup', function() {
        searchQuery = $(this).val().toLowerCase();
        render();
    });

    $('.filter-btn').on('click', function() {
        $('.filter-btn').removeClass('active');
        $(this).addClass('active');
        currentFilter = $(this).data('filter');
        render();
    });

    // Auto-refresh every 30 seconds
    let refreshInterval = setInterval(loadUsers, 30000);
    $(window).on('beforeunload', function() {
        clearInterval(refreshInterval);
    });

    // --- Check socket connection (debug) ---
    if (frappe.realtime && frappe.realtime.socket) {
        console.log('Socket connected:', frappe.realtime.socket.connected);
    } else {
        console.warn('Real-time socket not available.');
    }

    // Initial load
    loadUsers();
};