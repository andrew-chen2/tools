import Peer from "peerjs";

const generateCode = () => {
    const chars = "1234567890QWERTYUIOPASDFGHJKLZXCVBNM";
    const bytes = crypto.getRandomValues(new Uint8Array(6));

    return Array.from(bytes, (byte) => chars[byte % chars.length]).join('');
}

const conn_form = document.getElementById("conn-form");
const code = document.getElementById("code");
const conn_btn = document.getElementById("conn-btn");
const message = document.getElementById("message");

const my_code_container = document.getElementById("my-code-container");
const my_code = document.getElementById("my-code");
const copy_btn = document.getElementById("copy-btn");

const conn_container = document.getElementById("conn-container");
const conn_title = document.getElementById("conn-title");
const disconnect_btn = document.getElementById("disconnect-btn");

const MY_CODE = generateCode();
const peer = new Peer(MY_CODE);

let conn = null;

// Helpers

let messageTimeout;

const setMessage = (text) => {
    clearTimeout(messageTimeout);
    message.innerHTML = text;
    messageTimeout = setTimeout(() => {
        message.innerHTML = "";
    }, 3000);
}

const connected = (peer_id) => {
    conn_form.style.display = "none";
    my_code_container.style.display = "none";
    conn_container.style.display = "flex";
    conn_title.innerHTML = "You are connected to: " + peer_id;
    message.innerHTML = "";
    copy_btn.innerHTML = "Copy code";
}

const disconnected = () => {
    conn_form.style.display = "block";
    my_code_container.style.display = "block";
    conn_container.style.display = "none";
    conn_title.innerHTML = "";
}

// Connection stuff

const setupConnection = (new_conn) => {
    if (conn && conn.open) {
        new_conn.close();
        return;
    }

    conn = new_conn;

    conn.on("open", () => {
        connected(conn.peer);
    });

    conn.on("close", () => {
        setMessage("Connection closed!");
        disconnected();
    });

    conn.on("error", () => {
        setMessage("Connection error!");
        disconnected();
    });
}

// Peer events

peer.on("open", (id) => {
    my_code.textContent = id;
});

peer.on("connection", (incoming_conn) => {
    setupConnection(incoming_conn);
});

peer.on("error", (err) => {
    if (err.type === "peer-unavailable") {
        setMessage("Code not found!");
    } else {
        console.log(err.type)
    }
})

// DOM event listeners

copy_btn.addEventListener("click", () => {
    if (my_code.textContent != "") {
        navigator.clipboard.writeText(my_code.textContent);
        copy_btn.innerHTML = "Copied!";
        setTimeout(() => {
            copy_btn.innerHTML = "Copy code";
        }, 1000);
    }
});

conn_form.addEventListener("submit", (e) => {
    e.preventDefault();

    const input_code = code.value.trim().toUpperCase();
    if (!input_code) return;
    if (input_code == MY_CODE) {
        setMessage("You can't connect to yourself!");
        return;
    }

    conn_form.reset();
    setMessage("Connecting...");
    setupConnection(peer.connect(input_code));
});

disconnect_btn.addEventListener("click", () => {
    if (conn) conn.close();
});