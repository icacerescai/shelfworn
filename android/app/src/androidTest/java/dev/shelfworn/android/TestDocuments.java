package dev.shelfworn.android;

import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * A folder with one song, for the system's picker to offer: nobody's files are touched.
 * In Java because Android runs it in the tests' own process, where there is no Kotlin: that is in the app's.
 */
public class TestDocuments extends DocumentsProvider {
    private static final String FOLDER = "test:root", SONG = "test:track.wav";

    @Override public boolean onCreate() { return true; }

    @Override public Cursor queryRoots(String[] asked) {
        return row(asked, Map.of(Root.COLUMN_ROOT_ID, "test", Root.COLUMN_DOCUMENT_ID, FOLDER, Root.COLUMN_TITLE, "Shelfworn test",
            Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_IS_CHILD, Root.COLUMN_MIME_TYPES, "audio/*"));
    }
    @Override public Cursor queryDocument(String id, String[] asked) {
        boolean folder = id.equals(FOLDER);
        return row(asked, Map.of(Document.COLUMN_DOCUMENT_ID, id, Document.COLUMN_DISPLAY_NAME, folder ? "Test Music" : "track.wav",
            Document.COLUMN_MIME_TYPE, folder ? Document.MIME_TYPE_DIR : "audio/wav", Document.COLUMN_SIZE, folder ? 0L : (long) wav().length,
            Document.COLUMN_LAST_MODIFIED, 1234L, Document.COLUMN_FLAGS, 0));
    }
    @Override public Cursor queryChildDocuments(String parent, String[] asked, String order) { return queryDocument(SONG, asked); }
    @Override public boolean isChildDocument(String parent, String id) { return parent.equals(FOLDER) && id.equals(SONG); }

    @Override public ParcelFileDescriptor openDocument(String id, String mode, CancellationSignal signal) throws FileNotFoundException {
        if (!mode.equals("r")) throw new FileNotFoundException(mode);
        File file = new File(getContext().getCacheDir(), "test-tone.wav");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(wav());
        } catch (IOException e) {
            throw new FileNotFoundException(e.getMessage());
        }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    private static Cursor row(String[] asked, Map<String, Object> all) {
        String[] names = asked != null ? asked : all.keySet().toArray(new String[0]);
        MatrixCursor cursor = new MatrixCursor(names);
        Object[] values = new Object[names.length];
        for (int i = 0; i < names.length; i++) values[i] = all.get(names[i]);
        cursor.addRow(values);
        return cursor;
    }

    /** Thirty seconds of a quiet note. */
    public static byte[] wav() {
        int rate = 8000, size = rate * 30 * 2;
        ByteBuffer b = ByteBuffer.allocate(44 + size).order(ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + size).put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16)
            .putShort((short) 1).putShort((short) 1).putInt(rate).putInt(rate * 2).putShort((short) 2).putShort((short) 16)
            .put("data".getBytes(StandardCharsets.US_ASCII)).putInt(size);
        for (int i = 0; i < rate * 30; i++) b.putShort((short) (Math.sin(i * 2.0 * Math.PI * 440 / rate) * 2000));
        return b.array();
    }
}
