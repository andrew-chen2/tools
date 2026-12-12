import Peer from "peerjs";

const generateCode = () => {
    const chars = "1234567890QWERTYUIOPASDFGHJKLZXCVBNM";
    const bytes = crypto.getRandomValues(new Uint8Array(6));

    return Array.from(bytes, (byte) => chars[byte % chars.length]).join('');
}

const my_code = document.getElementById("my-code");
const copy_btn = document.getElementById("copy-btn");

copy_btn.addEventListener("click", function() {
    if (my_code.textContent != "") {
        navigator.clipboard.writeText(my_code.textContent);
        copy_btn.innerHTML = "Copied!";
        setTimeout(() => {
            copy_btn.innerHTML = "Copy code";
        }, 1000);
    }
});

const peer = new Peer(generateCode());
peer.on("open", function (id) {
    my_code.textContent = id;
});