// Reads the shared "upload" folder. Read-only: originals are never moved, renamed, or edited.
// Google Sheets/Docs uploaded there are exported to CSV/text.

const EXPORTS = {
  "application/vnd.google-apps.spreadsheet": { mime: "text/csv", ext: ".csv" },
  "application/vnd.google-apps.document": { mime: "text/plain", ext: ".txt" },
};

export function driveSource({ auth, folderId }) {
  const api = "https://www.googleapis.com/drive/v3";
  return {
    kind: "drive",
    async listFiles() {
      const out = [];
      let pageToken = "";
      do {
        const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and mimeType != 'application/vnd.google-apps.folder'`);
        const fields = encodeURIComponent("nextPageToken,files(id,name,mimeType,md5Checksum,modifiedTime,size,webViewLink,version)");
        const res = await auth.gfetch(`${api}/files?q=${q}&fields=${fields}&pageSize=200&orderBy=createdTime&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ""}`);
        if (!res.ok) throw new Error(`Drive list failed (${res.status}). Is the folder shared with the service account?`);
        const data = await res.json();
        for (const f of data.files || []) {
          const exp = EXPORTS[f.mimeType];
          out.push({
            id: f.id,
            name: exp && !f.name.toLowerCase().endsWith(exp.ext) ? `${f.name}${exp.ext}` : f.name,
            mimeType: exp ? exp.mime : f.mimeType,
            nativeMime: f.mimeType,
            // Native Google files have no checksum; their version number changes on every edit.
            md5: f.md5Checksum || `v${f.version}`,
            modifiedTime: f.modifiedTime,
            link: f.webViewLink,
          });
        }
        pageToken = data.nextPageToken || "";
      } while (pageToken);
      return out;
    },
    async download(file) {
      const exp = EXPORTS[file.nativeMime];
      const url = exp ? `${api}/files/${file.id}/export?mimeType=${encodeURIComponent(exp.mime)}` : `${api}/files/${file.id}?alt=media&supportsAllDrives=true`;
      const res = await auth.gfetch(url);
      if (!res.ok) throw new Error(`Drive download failed (${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 30 * 1024 * 1024) throw new Error("file larger than 30 MB");
      return buf;
    },
  };
}
