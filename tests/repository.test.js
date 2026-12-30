const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRepository } = require('../src/db');
const { buildRegistryPdfHtml } = require('../src/pdf/buildRegistryPdfHtml');

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tamer-proje-test-'));
  const dbPath = path.join(tmpDir, 'test-registry.db');
  const backupPath = path.join(tmpDir, 'backup.db');
  const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');

  const repo = createRepository({ dbPath, schemaPath });

  try {
    // 1. First-usage auth flow
    assert.equal(repo.hasUsers(), false, 'Database should start with no users');

    const user = repo.registerFirstUser({
      accountName: 'Ayşe Yılmaz',
      password: 'secret-password-123',
      initialSerialNumber: 11,
      initialDocumentNumber: 260001
    });
    assert.equal(user.accountName, 'Ayşe Yılmaz');
    assert.equal(repo.hasUsers(), true);

    assert.throws(
      () =>
        repo.registerFirstUser({
          accountName: 'Other User',
          password: 'password123'
        }),
      (err) => err.code === 'ALREADY_INITIALIZED'
    );

    const authed = repo.authenticate({
      accountName: 'ayşe yılmaz',
      password: 'secret-password-123'
    });
    assert.equal(authed.id, user.id);

    assert.throws(
      () => repo.authenticate({ accountName: 'Ayşe Yılmaz', password: 'wrong' }),
      (err) => err.code === 'INVALID_CREDENTIALS'
    );

    // 2. Next numbers using YY0000 architecture (260001 for 2026, 270001 for 2027)
    assert.deepEqual(repo.getNextNumbers('2026-07-01'), {
      nextSerialNumber: 11,
      nextDocumentNumber: 260001
    });
    assert.deepEqual(repo.getNextNumbers('2027-01-05'), {
      nextSerialNumber: 11,
      nextDocumentNumber: 270001
    });

    // 3. Create entry with multiple documents in 2026
    const entry11 = repo.createEntry(
      {
        serialNumber: 11,
        dateReceived: '2026-07-01',
        senderName: 'Elifsu Gültekin',
        registryMark: '542 404 84 37',
        documents: [
          { documentNumber: 260001, subject: 'lise d.' },
          { documentNumber: 260002, subject: 'Adli sicil' },
          { documentNumber: 260003, subject: 'Banka' },
          { documentNumber: 260004, subject: 'Transkript' },
          { documentNumber: 260005, subject: 'Mezun belg.' }
        ]
      },
      user.id
    );
    assert.equal(entry11.serialNumber, 11);
    assert.equal(entry11.documents.length, 5);
    assert.equal(entry11.createdByName, 'Ayşe Yılmaz');
    assert.equal(entry11.documents[0].createdByName, 'Ayşe Yılmaz');
    assert.deepEqual(repo.getNextNumbers('2026-10-01'), {
      nextSerialNumber: 12,
      nextDocumentNumber: 260006
    });
    // Rollover to 2027 automatically starts at 270001
    assert.deepEqual(repo.getNextNumbers('2027-01-02'), {
      nextSerialNumber: 12,
      nextDocumentNumber: 270001
    });

    // 4. Same person returning in 2027 is allowed and uses 270001
    const entry12 = repo.createEntry(
      {
        serialNumber: 12,
        dateReceived: '2027-01-03',
        senderName: 'Elifsu Gültekin',
        senderDetails: 'Bayraklı/İzmir',
        addressee: 'Fatoş H. Edu Master',
        documents: [{ documentNumber: 270001, subject: 'Banka' }]
      },
      user.id
    );
    assert.equal(entry12.serialNumber, 12);
    assert.deepEqual(repo.getNextNumbers('2027-01-10'), {
      nextSerialNumber: 13,
      nextDocumentNumber: 270002
    });
    // Backdating an entry to 2026 still suggests 260006
    assert.deepEqual(repo.getNextNumbers('2026-12-30'), {
      nextSerialNumber: 13,
      nextDocumentNumber: 260006
    });

    // 5. Duplicate serial_number and duplicate document_number are rejected
    assert.throws(
      () =>
        repo.createEntry({
          serialNumber: 11,
          dateReceived: '2027-01-05',
          senderName: 'Taylan Özer',
          documents: [{ documentNumber: 270002, subject: 'Banka' }]
        }),
      (err) => err.code === 'DUPLICATE_SERIAL_NUMBER'
    );

    assert.throws(
      () =>
        repo.createEntry({
          serialNumber: 13,
          dateReceived: '2026-10-05',
          senderName: 'Taylan Özer',
          documents: [{ documentNumber: 260003, subject: 'Banka' }]
        }),
      (err) => err.code === 'DUPLICATE_DOCUMENT_NUMBER'
    );

    // 6. Search by document number, sender name, and addressee
    const byDoc = repo.listEntries({ q: '260004' });
    assert.equal(byDoc.length, 1);
    assert.equal(byDoc[0].id, entry11.id);

    const bySender = repo.listEntries({ senderName: 'Elifsu Gültekin' });
    assert.equal(bySender.length, 2);

    const byAddressee = repo.listEntries({ addressee: 'Fatoş H. Edu Master' });
    assert.equal(byAddressee.length, 1);
    assert.equal(byAddressee[0].id, entry12.id);

    // 7. Update entry (preserving original document author while attributing new doc to editor)
    const secondUserRes = repo.db
      .prepare("INSERT INTO users (account_name, password_hash) VALUES ('Tamer', 'placeholder')")
      .run();
    const secondUserId = Number(secondUserRes.lastInsertRowid);

    const updated12 = repo.updateEntry(
      entry12.id,
      {
        serialNumber: 12,
        dateReceived: '2027-01-03',
        senderName: 'Elifsu Gültekin',
        senderDetails: 'Bayraklı/İzmir',
        addressee: 'Fatoş H. Edu Master',
        processor: 'Jana Nováková',
        archivalValue: 'A',
        retentionPeriod: '10',
        documents: [
          { id: entry12.documents[0].id, documentNumber: 270001, subject: 'Banka' },
          { documentNumber: 270002, subject: 'Ap' }
        ]
      },
      secondUserId
    );
    assert.equal(updated12.documents.length, 2);
    assert.equal(updated12.documents[0].createdByName, 'Ayşe Yılmaz');
    assert.equal(updated12.documents[1].createdByName, 'Tamer');
    assert.equal(updated12.processor, 'Jana Nováková');
    assert.equal(updated12.archivalValue, 'A');

    const byAuthor = repo.listEntries({ addedBy: 'Tamer' });
    assert.equal(byAuthor.length, 1);
    assert.equal(byAuthor[0].id, entry12.id);

    // 7b. Client profile aggregation and search
    const searchedProfiles = repo.searchSenderProfiles('Elifsu');
    assert.equal(searchedProfiles.length, 1);
    assert.equal(searchedProfiles[0].senderName, 'Elifsu Gültekin');
    assert.equal(searchedProfiles[0].entryCount, 2);
    assert.equal(searchedProfiles[0].documentCount, 7);

    const profile = repo.getSenderProfile('Elifsu Gültekin');
    assert.equal(profile.totalEntries, 2);
    assert.equal(profile.totalDocuments, 7);
    assert.equal(profile.firstDate, '2026-07-01');
    assert.equal(profile.lastDate, '2027-01-03');
    assert.ok(profile.details.includes('Bayraklı/İzmir'));
    assert.ok(profile.registryMarks.includes('542 404 84 37'));
    assert.ok(profile.addressees.includes('Fatoş H. Edu Master'));
    const bankaSummary = profile.documentTypes.find((d) => d.subject === 'Banka');
    assert.equal(bankaSummary.count, 2);
    assert.equal(profile.entries[0].serialNumber, 12);
    assert.equal(profile.entries[1].serialNumber, 11);

    // 8. Stats & autocomplete
    const stats = repo.getStats();
    assert.equal(stats.totalEntries, 2);
    assert.equal(stats.totalDocuments, 7);

    const sugg = repo.getAutocompleteSuggestions();
    assert.ok(sugg.senders.includes('Elifsu Gültekin'));
    assert.ok(sugg.addressees.includes('Fatoş H. Edu Master'));
    assert.ok(sugg.subjects.includes('Transkript'));

    // 9. Backup and CSV export
    await repo.backupToFile(backupPath);
    assert.ok(fs.existsSync(backupPath) && fs.statSync(backupPath).size > 0);

    const csv = repo.exportEntriesCsv({});
    assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM');
    assert.ok(csv.includes('Elifsu Gültekin'));
    assert.ok(csv.includes('Jana Nováková'));
    assert.ok(csv.includes('Tamer'));
    assert.ok(csv.includes('270002'));

    // 10. Password change & delete cascade
    repo.changePassword(user.id, {
      currentPassword: 'secret-password-123',
      newPassword: 'new-strong-password'
    });
    assert.ok(repo.authenticate({ accountName: 'Ayşe Yılmaz', password: 'new-strong-password' }));

    repo.deleteEntry(entry11.id);
    assert.equal(repo.getEntryById(entry11.id), null);
    assert.equal(repo.getStats().totalDocuments, 2);

    // 11. Settings persistence
    const savedSettings = repo.updateSettings({ language: 'sk', columnMode: 'all' });
    assert.equal(savedSettings.language, 'sk');
    assert.equal(savedSettings.columnMode, 'all');

    // 12. Server-side pagination (20 entries per page by default)
    for (let i = 0; i < 44; i += 1) {
      repo.createEntry(
        {
          serialNumber: 100 + i,
          dateReceived: '2027-02-01',
          senderName: `Client ${i}`,
          documents: [{ documentNumber: 271000 + i, subject: 'Banka' }]
        },
        user.id
      );
    }

    // Total entries now = 1 (entry12) + 44 = 45; total documents = 2 + 44 = 46
    const page1 = repo.listEntriesPage({ page: 1 });
    assert.equal(page1.pageSize, 20);
    assert.equal(page1.items.length, 20);
    assert.equal(page1.totalEntries, 45);
    assert.equal(page1.totalDocuments, 46);
    assert.equal(page1.totalPages, 3);
    assert.equal(page1.page, 1);

    const page3 = repo.listEntriesPage({ page: 3 });
    assert.equal(page3.items.length, 5);
    assert.equal(page3.page, 3);

    // Out-of-range page clamps safely to last valid page
    const clamped = repo.listEntriesPage({ page: 99 });
    assert.equal(clamped.page, 3);
    assert.equal(clamped.items.length, 5);

    // 13. Printable PDF HTML builder escapes HTML and preserves Turkish/Slovak text
    const pdfHtml = buildRegistryPdfHtml({
      title: 'PrekladDesk — Kayıt Defteri',
      pageSummary: 'Sayfa 1 / 3',
      columns: [
        { badge: '1', label: 'Sıra No', sub: 'Poradové číslo' },
        { badge: '3', label: 'Gönderen', sub: 'Odosielateľ' }
      ],
      rows: [
        [
          { text: '12', mono: true, bold: true },
          { text: 'Elifsu <script>alert(1)</script> Gültekin', sub: 'İzmir' }
        ]
      ]
    });
    assert.ok(pdfHtml.includes('Poradové číslo'));
    assert.ok(pdfHtml.includes('Kayıt Defteri'));
    assert.ok(!pdfHtml.includes('<script>alert(1)</script>'), 'PDF HTML must escape raw tags');
    assert.ok(pdfHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    console.log('All repository tests passed ✓');
  } finally {
    repo.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
