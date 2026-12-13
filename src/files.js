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
const incoming_files = new Map();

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
    incoming_files.clear();
    conn = null;
}

const sendFile = async (file) => {
    const CHUNK_SIZE = 64 * 1024;
    const MAX_BUFFERED = 256 * 1024;
    const file_id = crypto.randomUUID();
    const total_chunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const data_channel = conn.dataChannel;

    data_channel.bufferedAmountLowThreshold = 64 * 1024;

    let is_settled = false;

    const li = document.createElement("li");
    li.textContent = file.name;

    sent_list.appendChild(li);

    const cleanup = () => {
        conn.off("data", handleConfirm);
        conn.off("close", handleAbort);
        conn.off("error", handleAbort);
    };

    const fail = (message) => {
        if (is_settled) return;
        is_settled = true;
        cleanup();
        li.textContent = file.name + ` Failed (${message})!`;
        li.style.color = "red";
    };

    const handleConfirm = (data) => {
        if (data?.type === "TRANSFER_CONFIRM" && data.file_id === file_id) {
            is_settled = true;
            cleanup();
            li.textContent = file.name;
        }
    };

    const handleAbort = () => fail("Connection lost");

    conn.on("data", handleConfirm);
    conn.on("close", handleAbort);
    conn.on("error", handleAbort);

    const waitForBufferDrain = () => new Promise((resolve) => {
        if (data_channel.bufferedAmount <= MAX_BUFFERED || is_settled) return resolve();
        const onLow = () => {
            data_channel.removeEventListener("bufferedamountlow", onLow);
            resolve();
        };
        data_channel.addEventListener("bufferedamountlow", onLow);
    });

    try {
        conn.send({
            type: "FILE_META",
            file_id,
            filename: file.name,
            filetype: file.type,
            total_chunks
        });

        for (let chunk_index = 0; chunk_index < total_chunks; chunk_index++) {
            if (is_settled || !conn.open) return;

            await waitForBufferDrain();
            if (is_settled || !conn.open) return;

            const start = chunk_index * CHUNK_SIZE;
            const end = Math.min(start + CHUNK_SIZE, file.size);
            const buffer = await file.slice(start, end).arrayBuffer();

            conn.send({
                type: "FILE_CHUNK",
                file_id,
                chunk_index,
                buffer
            });

            const percentage = file.size === 0 ? 100 : Math.round((end / file.size) * 100);
            li.textContent = file.name + ` (${percentage}%)`;
        }
    } catch (err) {
        fail(err.message || "Transfer failed");
    }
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
        if (data?.type === "FILE_META") {
            incoming_files.set(data.file_id, {
                filename: data.filename || "download",
                filetype: data.filetype,
                total_chunks: data.total_chunks,
                received_count: 0,
                chunks: new Array(data.total_chunks)
            });
        } else if (data?.type === "FILE_CHUNK") {
            const transfer = incoming_files.get(data.file_id);
            if (!transfer) return;

            transfer.chunks[data.chunk_index] = data.buffer;
            transfer.received_count++;

            if (transfer.received_count == transfer.total_chunks) {
                const blob = new Blob(transfer.chunks, { type: transfer.filetype });
                const download_url = URL.createObjectURL(blob);

                const span = document.createElement("span");
                span.textContent = transfer.filename;
                span.style.marginRight = "1rem";

                const a = document.createElement("a");
                a.href = download_url;
                a.download = transfer.filename;
                a.textContent = "Download file";

                const li = document.createElement("li");
                li.appendChild(span);
                li.appendChild(a);
                file_list.appendChild(li);

                incoming_files.delete(data.file_id);

                conn.send({
                    type: "TRANSFER_CONFIRM",
                    file_id: data.file_id
                });
            }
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
        setMessage(err.type);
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
    setupConnection(peer.connect(input_code, { reliable: true }));
});

disconnect_btn.addEventListener("click", () => {
    if (conn) conn.close();
});

upload_form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const files = [...file_input.files];
    if (!files || !conn) return;

    upload_form.reset();

    for (const file of files) {
        await sendFile(file);
    }
});