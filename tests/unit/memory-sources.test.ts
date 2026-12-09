import { expect, it } from "vitest";
import { prepareImport, splitMailbox } from "@/modules/memory/imports";

it("keeps mailbox bytes, MIME attachments and a stable thread reference", async () => {
  const first = ['From fixture@example.org Sat Nov  1 12:00:00 2025', 'From: Ada <fixture@example.org>', 'To: reader@example.org',
    'Subject: Launch kit', 'Date: Sat, 1 Nov 2025 12:00:00 +0000', 'Message-ID: <first@example.org>', 'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="fixture"', '', '--fixture', 'Content-Type: text/plain; charset=UTF-8', '',
    'Café launch', '--fixture', 'Content-Type: text/plain; name="notes.txt"', 'Content-Disposition: attachment; filename="notes.txt"',
    'Content-Transfer-Encoding: base64', '', 'dGVzdA==', '--fixture--', ''];
  const second = ['From fixture@example.org Sun Nov  2 12:00:00 2025','From: Ada <fixture@example.org>', 'Subject: Re: Launch kit',
    'Message-ID: <second@example.org>', 'References: <first@example.org>', '', 'Second message'];
  const body = [...first, ...second].join("\n");
  expect(splitMailbox(new TextEncoder().encode(body))).toHaveLength(2);
  const prepared = await prepareImport([new File([body], "work.mbox")], "mail", "Work");
  expect(prepared.rows[0]).toMatchObject({ author:"Ada", body:"Café launch", thread:"<first@example.org>", attachmentNames:["notes.txt"],
    files:[{ name:"notes.txt", data:"dGVzdA==" }] });
  expect(prepared.rows[1]).toMatchObject({ thread:"<first@example.org>", externalId:"<second@example.org>" });
});

it("imports link-only social records and ignores non-content files", async () => {
  const file = new File(['window.YTD.like.part0 = [{"like":{"tweetId":"42","expandedUrl":"https://x.com/example/status/42"}}];'], "like.js");
  const ignored = new File(['[{"title":"Private settings","description":"Excluded"}]'], "settings.json");
  const result = await prepareImport([file,ignored],"x","Account");
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]).toMatchObject({ externalId:"42", url:"https://x.com/example/status/42", body:"" });
  expect(result.skipped).toBe(1);
});

it("accepts WhatsApp dates, multiline text and iMessage CSV IDs", async () => {
  const chat = new File(["[07/04/2026, 09:01:22] Ada: Keep this\nsecond line\n[07/04/2026, 09:03:00] Ben: Agreed"], "chat.txt");
  const result = await prepareImport([chat],"whatsapp","Phone");
  expect(result.rows.map((row) => row.body)).toEqual(["Keep this\nsecond line","Agreed"]);
  expect(new Date(result.rows[0]!.sentAt!).getMonth()).toBe(3);
  const csv = new File(["GUID,Date,Sender,Conversation,Text\nmessage-123,2026-04-07T10:02:00Z,Ada,Project,This is a note"],"iMessage.csv");
  const messages=await prepareImport([csv],"imessage","Phone");
  expect(messages.rows[0]).toMatchObject({ externalId:"message-123",author:"Ada",thread:"Project",body:"This is a note" });
});

it("extracts the text layer of a PDF while preserving its original bytes", async () => {
  const content = "BT /F1 14 Tf 30 100 Td (Memory PDF fixture) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [idx, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => String(offset).padStart(10, "0") + " 00000 n ").join("\n")}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const imported = await prepareImport([new File([pdf], "Messages.pdf")], "imessage", "Local");
  expect(imported.rows[0]?.body).toContain("Memory PDF fixture");
  expect(imported.rows[0]?.files?.[0]?.name).toBe("Messages.pdf");
});
