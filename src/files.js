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

const conn_container = document.getElementById("conn-container");
const conn_title = document.getElementById("conn-title");
const disconnect_btn = document.getElementById("disconnect-btn");

const upload_form = document.getElementById("upload-form");
const file_input = document.getElementById("file-input");
const transfer_btn = document.getElementById("transfer-btn");
const upload_message = document.getElementById("upload-message");

const file_list = document.getElementById("file-list");
const sent_list = document.getElementById("sent-list");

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

let uploadMessageTimeout;
const setUploadMessage = (text) => {
    clearTimeout(uploadMessageTimeout);
    upload_message.innerHTML = text;
    uploadMessageTimeout = setTimeout(() => {
        upload_message.innerHTML = "";
    }, 3000);
}

const connected = (peer_id) => {
    conn_form.style.display = "none";
    my_code_container.style.display = "none";
    conn_container.style.display = "block";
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

    conn.on("data", (data) => {
        if (data?.type === "FILE_TRANSFER") {
            const blob = new Blob([data.file], { type: data.filetype });
            const download_url = URL.createObjectURL(blob);

            const span = document.createElement("span");
            span.innerHTML = data.filename || 'download';
            span.style.marginRight = "1rem";

            const a = document.createElement("a");
            a.href = download_url;
            a.download = data.filename || 'download';
            a.innerHTML = "Download file";

            const li = document.createElement("li");
            li.appendChild(span);
            li.appendChild(a);
            
            file_list.appendChild(li);

            conn.send({
                type: "TRANSFER_CONFIRM",
                filename: data.filename
            })
        } else if (data?.type === "TRANSFER_CONFIRM") {
            const li = document.createElement("li");
            li.innerHTML = data.filename;

            sent_list.appendChild(li);
        }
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

    const input_code = code_input.value.trim().toUpperCase();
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

upload_form.addEventListener("submit", (e) => {
    e.preventDefault();

    const files = [...file_input.files];
    if (!files || !conn) return;

    upload_form.reset();

    for (const file of files) {
        conn.send({
            type: "FILE_TRANSFER",
            file: file,
            filename: file.name,
            filetype: file.type
        });
    }
});