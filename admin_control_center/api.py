import frappe
from frappe import _
from frappe.utils import now

@frappe.whitelist()
def get_user_activity_list():
    """Returns users with their online/active session status, last IP, and role info."""
    if not frappe.has_permission("User", "read"):
        frappe.throw(_("Not authorized"), frappe.PermissionError)

    timeout_seconds = 15 * 60
    current_time = now()

    active_sessions = frappe.db.sql("""
        SELECT user, ipaddress, MAX(lastupdate) as last_active
        FROM tabSessions
        WHERE TIMESTAMPDIFF(SECOND, lastupdate, %s) < %s
        GROUP BY user
    """, (current_time, timeout_seconds), as_dict=True)

    session_map = {}
    for s in active_sessions:
        session_map[s.user] = {"ip": s.ipaddress, "last_active": s.last_active}

    users = frappe.get_all(
        "User",
        filters={"enabled": 1, "user_type": "System User"},
        fields=["name", "full_name", "user_image", "last_login", "last_ip", "role_profile_name"]
    )

    result = []
    for user in users:
        is_online = user.name in session_map
        session_info = session_map.get(user.name, {})
        last_ip = session_info.get("ip") or user.last_ip or "N/A"
        last_active = session_info.get("last_active") or user.last_login or None

        result.append({
            "name": user.name,
            "full_name": user.full_name or user.name,
            "user_image": user.user_image,
            "is_online": is_online,
            "last_ip": last_ip,
            "last_login": last_active,
            "role_profile": user.role_profile_name or "Standard User"
        })

    result.sort(key=lambda x: (not x["is_online"], x["last_login"] or ""), reverse=False)
    return result

@frappe.whitelist()
def broadcast_live_message(data):
    """Publishes a real-time message to all connected sessions."""
    if "System Manager" not in frappe.get_roles():
        frappe.throw(_("Only System Managers can send broadcasts."))

    # Parse JSON string if needed
    if isinstance(data, str):
        data = frappe.parse_json(data)

    title = data.get('title', 'Admin Broadcast')
    message = data.get('message')
    if not message:
        frappe.throw(_("Message content is required."))

    frappe.publish_realtime(
        event="admin_broadcast",
        message={"title": title, "content": message},
        user=None  # Broadcast to all online users
    )
    return {"status": "success"}

@frappe.whitelist()
def force_logout_user(user_id):
    if "System Manager" not in frappe.get_roles():
        frappe.throw(_("Only System Managers can force logout users."))

    if user_id == frappe.session.user:
        frappe.throw(_("You cannot force logout your own current session."))

    # 1. Emit real-time event FIRST (so the client gets it while socket is active)
    frappe.publish_realtime(
        event="force_logout",
        message={"reason": "Your session was terminated by an Administrator."},
        user=user_id
    )

    # 2. Delete from DB
    before = frappe.db.count("Sessions", {"user": user_id})
    frappe.db.delete("Sessions", {"user": user_id})
    frappe.db.commit()
    after = frappe.db.count("Sessions", {"user": user_id})
    frappe.log_error(f"Force logout {user_id}: sessions before {before}, after {after}", "Force Logout")

    # 3. Invalidate Redis session (this will disconnect the socket)
    try:
        from frappe.sessions import Session
        session = Session(user=user_id)
        session.invalidate()
        frappe.cache().setex(f"force_logout:{user_id}", 60, "1")
    except Exception:
        pass

    return {"status": "success"}

@frappe.whitelist()
def trigger_password_reset(user_id):
    """Triggers standard Frappe password reset email flow."""
    if "System Manager" not in frappe.get_roles():
        frappe.throw(_("Only System Managers can trigger password resets."))

    from frappe.core.doctype.user.user import reset_password
    reset_password(user_id)
    return {"status": "success"}

@frappe.whitelist(allow_guest=True)
def check_force_logout():
    user = frappe.session.user
    if not user or user == "Guest":
        return {"force_logout": False}
    key = f"force_logout:{user}"
    val = frappe.cache().get(key)
    if val:
        frappe.cache().delete(key)
        return {"force_logout": True}
    return {"force_logout": False}