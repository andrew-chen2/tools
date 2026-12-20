import Peer from "peerjs";

const generateCode = () => {
    const chars = "1234567890QWERTYUIOPASDFGHJKLZXCVBNM";
    const bytes = crypto.getRandomValues(new Uint8Array(6));

    return Array.from(bytes, (byte) => chars[byte % chars.length]).join('');
}

const conn_form = document.getElementById("conn-form");
const code_input = document.getElementById("code-input");
const conn_btn = document.getElementById("conn-btn");
const message = document.getElementById("message");

const my_code_container = document.getElementById("my-code-container");
const my_code = document.getElementById("my-code");
const copy_btn = document.getElementById("copy-btn");
const copy_message = document.getElementById("copy-message");

const conn_container = document.getElementById("conn-container");
const conn_title = document.getElementById("conn-title");
const disconnect_btn = document.getElementById("disconnect-btn");

const message_form = document.getElementById("message-form");
const message_input = document.getElementById("message-input");
const send_btn = document.getElementById("send-btn");

const messages_list = document.getElementById("messages-list");

const MY_CODE = "C" + generateCode();
const peer = new Peer(MY_CODE);

let conn = null;

// Helpers

let messageTimeout;
const setMessage = (text) => {
    clearTimeout(messageTimeout);
    message.textContent = text;
    messageTimeout = setTimeout(() => {
        message.textContent = "";
    }, 3000);
}

let copyMessageTimeout;
const setCopyMessage = (text) => {
    clearTimeout(copyMessageTimeout);
    copy_message.textContent = text;
    copyMessageTimeout = setTimeout(() => {
        copy_message.textContent = "";
    }, 1000);
}

const connected = (peer_id) => {
    conn_form.style.display = "none";
    my_code_container.style.display = "none";
    conn_container.style.display = "flex";
    conn_title.textContent = "You are connected to: " + peer_id;
    message.textContent = "";
    message_input.focus();
}

const disconnected = () => {
    conn_btn.disabled = false;
    conn_form.style.display = "block";
    my_code_container.style.display = "block";
    conn_container.style.display = "none";
    conn_title.textContent = "";
    messages_list.innerHTML = "";
    conn = null;
}

let pending_timeout = null;
let attempt_id = 0;

const clearPendingAttempt = () => {
    clearTimeout(pending_timeout);
    pending_timeout = null;
}

const createMessageElement = (message, incoming = false) => {
    const bubble = document.createElement("span");
    bubble.className = "bubble";
    bubble.textContent = message;
    bubble.style.backgroundColor = incoming ? "gainsboro" : "dodgerblue";
    bubble.style.marginLeft = incoming ? "0" : "auto";
    bubble.style.marginRight = incoming ? "auto" : "0";

    return bubble;
}

// Connection stuff

const setupConnection = (new_conn, current_attempt = null) => {
    if (conn && conn.open) {
        new_conn.close();
        conn_btn.disabled = false;
        return;
    }

    conn = new_conn;

    conn.on("open", () => {
        if (current_attempt !== null && current_attempt !== attempt_id) {
            new_conn.close();
            return;
        }
        clearPendingAttempt();
        connected(conn.peer);
    });

    conn.on("close", () => {
        if (conn !== new_conn) return;
        clearPendingAttempt();
        setMessage("Connection closed!");
        disconnected();
    });

    conn.on("error", () => {
        if (conn !== new_conn) return;
        clearPendingAttempt();
        setMessage("Connection error!");
        disconnected();
    });

    conn.on("data", (data) => {
        if (data?.type === "MESSAGE") {
            const message = data.message;
            if (typeof message !== "string") return;
            if (message.length > 1000) return;

            const message_el = createMessageElement(message, true);
            const at_bottom = messages_list.scrollHeight - messages_list.scrollTop <= messages_list.clientHeight + 1;
            messages_list.appendChild(message_el);
            if (at_bottom) {
                message_el.scrollIntoView();
            }
        }
    });
}

// Peer events

peer.on("open", (id) => {
    my_code.textContent = id;
    copy_btn.disabled = false;
    conn_btn.disabled = false;
});

peer.on("connection", (incoming_conn) => {
    setupConnection(incoming_conn);
});

peer.on("error", (err) => {
    clearPendingAttempt();
    if (conn && !conn.open) {
        conn.close();
        conn = null;
    }
    conn_btn.disabled = false;
    if (err.type === "peer-unavailable") {
        setMessage("Code not found!");
    } else {
        setMessage(err.type);
    }
})

// DOM event listeners

copy_btn.addEventListener("click", async () => {
    if (my_code.textContent != "") {
        try {
            await navigator.clipboard.writeText(my_code.textContent);
            setCopyMessage("Copied to clipboard!");
        } catch {
            setCopyMessage("Failed to copy!");
        }
    }
});

conn_form.addEventListener("submit", (e) => {
    e.preventDefault();

    const input_code = code_input.value.trim().toUpperCase();
    if (conn && conn.open) return;
    if (!input_code) return;
    if (input_code == MY_CODE) {
        conn_form.reset();
        setMessage("You can't connect to yourself!");
        return;
    }
    if (!input_code.startsWith("C")) {
        conn_form.reset();
        setMessage("Invalid code.");
        return;
    }

    if (conn && !conn.open) {
        conn.close();
        conn = null;
    }

    clearPendingAttempt();
    const current_attempt = ++attempt_id;

    conn_btn.disabled = true;
    conn_form.reset();
    setMessage("Connecting...");

    const new_conn = peer.connect(input_code, { reliable: true });
    setupConnection(new_conn, current_attempt);

    pending_timeout = setTimeout(() => {
        if (current_attempt !== attempt_id || (conn && conn.open)) return;
        if (conn === new_conn) {
            new_conn.close();
            conn = null;
        } conn_btn.disabled = false;
        setMessage("Connection timed out.");
    }, 5000);
});

disconnect_btn.addEventListener("click", () => {
    if (confirm("Are you sure you want to disconnect?") == true && conn) conn.close();
});

message_form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const message = message_input.value.trim();

    if (message === "" || !conn) return;

    message_form.reset();
    send_btn.disabled = true;
    
    conn.send({
        type: "MESSAGE",
        message,
    });

    const message_el = createMessageElement(message);
    messages_list.appendChild(message_el);
    message_el.scrollIntoView();
});

window.addEventListener("beforeunload", () => {
    conn?.close();
});

message_input.addEventListener("input", () => {
    send_btn.disabled = message_input.value.trim() === "";
});