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

const upload_form = document.getElementById("upload-form");
const file_input = document.getElementById("file-input");
const transfer_btn = document.getElementById("transfer-btn");

const file_list = document.getElementById("file-list");
const sent_list = document.getElementById("sent-list");

const MY_CODE = "F" + generateCode();
const peer = new Peer(MY_CODE);

let conn = null;
const incoming_files = new Map();
const download_urls = new Set();

const MAX_FILE_SIZE = 512 * 1024 * 1024;
const CHUNK_SIZE = 256 * 1024;
const MAX_BUFFERED = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;
const MAX_CHUNKS = MAX_FILE_SIZE / CHUNK_SIZE;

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
    conn_container.style.display = "block";
    conn_title.textContent = "You are connected to: " + peer_id;
    message.textContent = "";
    file_list.innerHTML = "";
    sent_list.innerHTML = "";
    for (const url of download_urls) {
        URL.revokeObjectURL(url);
    }
    download_urls.clear();
}

const disconnected = () => {
    conn_btn.disabled = false;
    conn_form.style.display = "block";
    my_code_container.style.display = "block";
    conn_container.style.display = "none";
    conn_title.textContent = "";
    incoming_files.clear();
    conn = null;
}

let pending_timeout = null;
let attempt_id = 0;

const clearPendingAttempt = () => {
    clearTimeout(pending_timeout);
    pending_timeout = null;
}

const createDownloadLink = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    download_urls.add(url);

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.textContent = "Download file";
    a.target = "_blank";

    return a;
};

// File sending

const sendFile = async (file) => {
    const file_id = crypto.randomUUID();
    const total_chunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const data_channel = conn?.dataChannel;
    const peer_connection = conn?.peerConnection;
    
    if (!conn || !conn.open || !data_channel || !peer_connection) return;

    data_channel.bufferedAmountLowThreshold = LOW_WATER;

    let is_settled = false;
    let active_low_listener = null;
    let active_low_resolve = null;
    let confirm_timeout;

    const li = document.createElement("li");
    li.textContent = file.name;

    sent_list.appendChild(li);

    const cleanup = () => {
        if (active_low_listener) {
            data_channel.removeEventListener("bufferedamountlow", active_low_listener);
            active_low_listener = null;
        }
        if (active_low_resolve) {
            const resolve = active_low_resolve;
            active_low_resolve = null;
            resolve();
        }
        data_channel.removeEventListener("close", handleAbort);
        peer_connection.removeEventListener("iceconnectionstatechange", handleIceStateChange);
        conn?.off("data", handleConfirm);
        conn?.off("close", handleAbort);
        conn?.off("error", handleAbort);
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
            clearTimeout(confirm_timeout);
            is_settled = true;
            cleanup();
            li.textContent = file.name;
        }
    };

    const handleAbort = () => fail("Connection lost");

    conn.on("data", handleConfirm);
    conn.on("close", handleAbort);
    conn.on("error", handleAbort);

    data_channel.addEventListener("close", handleAbort);

    const handleIceStateChange = () => {
        const state = peer_connection.iceConnectionState;

        if (state === "failed" || state === "closed") {
            handleAbort();
        }

        if (state === "disconnected") {
            setTimeout(() => {
                if (peer_connection.iceConnectionState != "connected" && peer_connection.iceConnectionState != "completed") {
                    handleAbort();
                }
            }, 5000);
        }
    };

    peer_connection.addEventListener("iceconnectionstatechange", handleIceStateChange);

    const waitForBufferDrain = () => new Promise((resolve) => {
        if (data_channel.bufferedAmount <= MAX_BUFFERED || is_settled || !conn?.open) return resolve();
        const onLow = () => {
            active_low_listener = null;
            active_low_resolve = null;
            data_channel.removeEventListener("bufferedamountlow", onLow);
            resolve();
        };
        active_low_listener = onLow;
        active_low_resolve = resolve;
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

        let percentage = 0;

        for (let chunk_index = 0; chunk_index < total_chunks; chunk_index++) {
            if (is_settled) return;
            if (!conn.open) {
                fail("Connection lost");
                return;
            }

            await waitForBufferDrain();

            if (is_settled) return;
            if (!conn.open) {
                fail("Connection lost");
                return;
            }

            const start = chunk_index * CHUNK_SIZE;
            const end = Math.min(start + CHUNK_SIZE, file.size);
            const buffer = await file.slice(start, end).arrayBuffer();

            conn.send({
                type: "FILE_CHUNK",
                file_id,
                chunk_index,
                buffer
            });

            const new_percentage = file.size === 0 ? 100 : Math.round((end / file.size) * 100);
            if (percentage != new_percentage) {
                percentage = new_percentage;
                li.textContent = file.name + ` (${percentage}%)`;
            }
        }
    } catch (err) {
        fail(err.message || "Transfer failed");
    }

    if (!is_settled) {
        confirm_timeout = setTimeout(() => {
            is_settled = true;
            cleanup();
            li.textContent = file.name + " (Unconfirmed)";
        }, 10000);
    }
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
        if (data?.type === "FILE_META") {
            if (typeof data.file_id !== "string" || !data.file_id.trim() || incoming_files.has(data.file_id)) {
                return;
            }

            const validated_chunks = Number.isInteger(data.total_chunks) && data.total_chunks > 0 ? data.total_chunks : 1;
            const validated_filetype = typeof data.filetype === "string" ? data.filetype : "application/octet-stream";

            if (validated_chunks > MAX_CHUNKS) return;

            incoming_files.set(data.file_id, {
                filename: data.filename || "download",
                filetype: validated_filetype,
                total_chunks: validated_chunks,
                received_count: 0,
                chunks: new Array(validated_chunks)
            });
        } else if (data?.type === "FILE_CHUNK") {
            const transfer = incoming_files.get(data.file_id);
            if (!transfer) return;

            if (!Number.isInteger(data.chunk_index) || data.chunk_index < 0 || data.chunk_index >= transfer.total_chunks) {
                return;
            }

            const buffer = data.buffer

            const byte_length = buffer instanceof ArrayBuffer
                ? buffer.byteLength
                : ArrayBuffer.isView(buffer)
                    ? buffer.byteLength
                    : -1;

            if (byte_length < 0 || byte_length > CHUNK_SIZE) {
                incoming_files.delete(data.file_id);
                return;
            }

            if (transfer.chunks[data.chunk_index] === undefined) {
                transfer.chunks[data.chunk_index] = buffer;
                transfer.received_count++;
            }

            if (transfer.received_count == transfer.total_chunks) {
                const blob = new Blob(transfer.chunks, { type: /* transfer.filetype */"application/octet-stream" });

                const span = document.createElement("span");
                span.textContent = transfer.filename;
                span.style.marginRight = "1rem";

                const a = createDownloadLink(blob, transfer.filename);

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
    if (!input_code.startsWith("F")) {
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

upload_form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const files = [...file_input.files];
    if (!files || !conn) return;

    upload_form.reset();
    transfer_btn.disabled = true;

    for (const file of files) {
        if (file.size > MAX_FILE_SIZE) {
            alert("One or more files is too large!");
            return;
        }
    }

    for (const file of files) {
        await sendFile(file);
    }
});

window.addEventListener("beforeunload", () => {
    conn?.close();
    for (const url of download_urls) {
        URL.revokeObjectURL(url);
    }
});

file_input.addEventListener("change", () => {
    transfer_btn.disabled = file_input.files.length === 0;
});