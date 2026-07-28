// admin_control_center/public/js/global_force_logout.js

frappe.ready(function() {
    // Listen for force logout event
    frappe.realtime.on('force_logout', function(data) {
        console.log('Force logout event received (global).', data);
        frappe.msgprint({
            title: 'Logged Out',
            message: data.reason || 'Your session was terminated by an Administrator.',
            indicator: 'red'
        });
        setTimeout(function() {
            window.location.href = '/login';
        }, 2000);
    });

    // Polling fallback (check every 10 seconds)
    function checkForceLogout() {
        frappe.call({
            method: 'admin_control_center.api.check_force_logout',
            callback: function(r) {
                if (r.message && r.message.force_logout) {
                    frappe.msgprint({
                        title: 'Logged Out',
                        message: 'Your session was terminated by an Administrator.',
                        indicator: 'red'
                    });
                    setTimeout(function() {
                        window.location.href = '/login';
                    }, 2000);
                }
            }
        });
    }

    // Start polling every 10 seconds
    setInterval(checkForceLogout, 10000);
});