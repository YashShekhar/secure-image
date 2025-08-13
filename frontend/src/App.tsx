"use client";

import type React from "react";

import { useRef, useState } from "react";

// Simple crypto utilities
async function generateKeyPair() {
  return await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveKey"]
  );
}

async function exportPublicKey(publicKey: CryptoKey): Promise<string> {
  const exported = await crypto.subtle.exportKey("raw", publicKey);
  return btoa(String.fromCharCode(...new Uint8Array(exported)));
}

async function importPublicKey(keyData: string): Promise<CryptoKey> {
  const binaryString = atob(keyData);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  return await crypto.subtle.importKey(
    "raw",
    bytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
}

async function deriveSharedKey(
  privateKey: CryptoKey,
  publicKey: CryptoKey
): Promise<CryptoKey> {
  return await crypto.subtle.deriveKey(
    { name: "ECDH", public: publicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptData(key: CryptoKey, data: ArrayBuffer) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    data
  );

  return {
    iv: btoa(String.fromCharCode(...iv)),
    data: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
  };
}

async function decryptData(
  key: CryptoKey,
  ivBase64: string,
  dataBase64: string
): Promise<ArrayBuffer> {
  const iv = new Uint8Array(
    atob(ivBase64)
      .split("")
      .map((c) => c.charCodeAt(0))
  );
  const data = new Uint8Array(
    atob(dataBase64)
      .split("")
      .map((c) => c.charCodeAt(0))
  );

  return await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
}

export default function App() {
  const [myId, setMyId] = useState("");
  const [peerId, setPeerId] = useState("");
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("Disconnected");
  const [keyExchangeComplete, setKeyExchangeComplete] = useState(false);
  const [receivedImages, setReceivedImages] = useState<
    Array<{ from: string; url: string; name: string }>
  >([]);

  const wsRef = useRef<WebSocket | null>(null);
  const keyPairRef = useRef<CryptoKeyPair | null>(null);
  const sharedKeyRef = useRef<CryptoKey | null>(null);

  const connect = () => {
    if (!myId.trim()) {
      alert("Please enter your ID");
      return;
    }

    const ws = new WebSocket("ws://localhost:8080");
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setStatus("Connected to server");
      ws.send(JSON.stringify({ type: "join", from: myId }));
    };

    ws.onmessage = async (event) => {
      try {
        const message = JSON.parse(event.data);

        if (message.type === "key-exchange") {
          if (!keyPairRef.current) {
            keyPairRef.current = await generateKeyPair();
          }

          const peerPublicKey = await importPublicKey(message.publicKey);
          sharedKeyRef.current = await deriveSharedKey(
            keyPairRef.current.privateKey,
            peerPublicKey
          );

          // Send our public key back
          const myPublicKey = await exportPublicKey(
            keyPairRef.current.publicKey
          );
          ws.send(
            JSON.stringify({
              type: "key-response",
              to: message.from,
              from: myId,
              publicKey: myPublicKey,
            })
          );

          setKeyExchangeComplete(true);
          setStatus(`Key exchange complete with ${message.from}`);
        }

        if (message.type === "key-response") {
          const peerPublicKey = await importPublicKey(message.publicKey);
          if (keyPairRef.current) {
            sharedKeyRef.current = await deriveSharedKey(
              keyPairRef.current.privateKey,
              peerPublicKey
            );
            setKeyExchangeComplete(true);
            setStatus(`Key exchange complete with ${message.from}`);
          }
        }

        if (message.type === "encrypted-image") {
          if (!sharedKeyRef.current) {
            setStatus("Cannot decrypt - no shared key");
            return;
          }

          try {
            const decrypted = await decryptData(
              sharedKeyRef.current,
              message.iv,
              message.data
            );
            const blob = new Blob([decrypted], { type: message.mimeType });
            const url = URL.createObjectURL(blob);

            setReceivedImages((prev) => [
              ...prev,
              {
                from: message.from,
                url,
                name: message.fileName,
              },
            ]);
            setStatus(`Received image: ${message.fileName}`);
          } catch (error) {
            console.error("Decryption failed:", error);
            setStatus("Failed to decrypt image");
          }
        }
      } catch (error) {
        console.error("Message handling error:", error);
      }
    };

    ws.onclose = () => {
      setConnected(false);
      setStatus("Disconnected");
      setKeyExchangeComplete(false);
      keyPairRef.current = null;
      sharedKeyRef.current = null;
    };

    ws.onerror = () => {
      setStatus("Connection error");
    };
  };

  const startKeyExchange = async () => {
    if (!wsRef.current || !peerId.trim()) {
      alert("Connect first and enter peer ID");
      return;
    }

    try {
      keyPairRef.current = await generateKeyPair();
      const publicKey = await exportPublicKey(keyPairRef.current.publicKey);

      wsRef.current.send(
        JSON.stringify({
          type: "key-exchange",
          to: peerId,
          from: myId,
          publicKey,
        })
      );

      setStatus("Key exchange initiated...");
    } catch (error) {
      console.error("Key exchange failed:", error);
      setStatus("Key exchange failed");
    }
  };

  const sendImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !wsRef.current || !sharedKeyRef.current) {
      alert("Select a file and complete key exchange first");
      return;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const encrypted = await encryptData(sharedKeyRef.current, arrayBuffer);

      wsRef.current.send(
        JSON.stringify({
          type: "encrypted-image",
          to: peerId,
          from: myId,
          iv: encrypted.iv,
          data: encrypted.data,
          fileName: file.name,
          mimeType: file.type,
        })
      );

      setStatus(`Sent encrypted image: ${file.name}`);
      event.target.value = "";
    } catch (error) {
      console.error("Image encryption failed:", error);
      setStatus("Failed to encrypt image");
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-6 font-sans">
      <h1 className="text-3xl font-bold text-center mb-8">
        🔒 Secure P2P Image Share
      </h1>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div>
          <label className="block text-sm font-medium mb-2">Your ID</label>
          <input
            type="text"
            value={myId}
            onChange={(e) => setMyId(e.target.value)}
            placeholder="Enter your ID (e.g., alice)"
            className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-2">Peer ID</label>
          <input
            type="text"
            value={peerId}
            onChange={(e) => setPeerId(e.target.value)}
            placeholder="Enter peer ID (e.g., bob)"
            className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-3 mb-6">
        <button
          onClick={connect}
          disabled={connected}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400"
        >
          {connected ? "Connected" : "Connect"}
        </button>
        <button
          onClick={startKeyExchange}
          disabled={!connected || keyExchangeComplete}
          className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:bg-gray-400"
        >
          {keyExchangeComplete ? "Keys Exchanged" : "Exchange Keys"}
        </button>
        <label className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 cursor-pointer">
          Send Image
          <input
            type="file"
            accept="image/*"
            onChange={sendImage}
            disabled={!keyExchangeComplete}
            className="hidden"
          />
        </label>
      </div>

      <div className="bg-gray-100 p-4 rounded-lg mb-6">
        <p className="text-sm">
          <strong>Status:</strong> {status}
          {connected && " • Connected"}
          {keyExchangeComplete && " • 🔑 Secure"}
        </p>
      </div>

      <div>
        <h2 className="text-xl font-semibold mb-4">📥 Received Images</h2>
        {receivedImages.length === 0 ? (
          <p className="text-gray-500">No images received yet</p>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {receivedImages.map((img, index) => (
              <div
                key={index}
                className="bg-white rounded-lg overflow-hidden shadow-md"
              >
                <img
                  src={img.url || "/placeholder.svg"}
                  alt={img.name}
                  className="w-full h-32 object-cover"
                />
                <div className="p-2">
                  <p className="text-xs text-gray-600">From: {img.from}</p>
                  <p className="text-xs text-gray-600">{img.name}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-8 p-4 bg-blue-50 rounded-lg">
        <p className="text-sm text-blue-800">
          <strong>Instructions:</strong> Open two browser tabs. Use different
          IDs (like "alice" and "bob"). Connect both, then one person clicks
          "Exchange Keys". Wait for "Secure" status, then send images!
        </p>
      </div>
    </div>
  );
}
