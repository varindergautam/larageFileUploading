const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const CHUNK_DIR = path.join(__dirname, 'chunks');
const UPLOAD_DIR = path.join(__dirname, 'uploads');

// ensure directories exist
[CHUNK_DIR, UPLOAD_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir);
    }
});


// =============================
// ✅ 0. HTML Upload Page
// =============================
app.get('/upload', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});


// =============================
// ✅ 1. UPLOAD CHUNK
// =============================
app.post('/upload-chunk', (req, res) => {

    const fileName = req.headers['file-name'];
    const chunkIndex = req.headers['chunk-index'];

    let errors = [];

    if (!fileName) errors.push('file-name header is required');
    if (chunkIndex === undefined) errors.push('chunk-index header is required');

    if (errors.length > 0) {
        return res.status(400).json({
            status: false,
            message: 'Validation failed',
            errors
        });
    }

    const chunkFolder = path.join(CHUNK_DIR, fileName);

    if (!fs.existsSync(chunkFolder)) {
        fs.mkdirSync(chunkFolder, { recursive: true });
    }

    const chunkPath = path.join(chunkFolder, String(chunkIndex));
    const writeStream = fs.createWriteStream(chunkPath);

    req.pipe(writeStream);

    writeStream.on('finish', () => {
        res.json({
            status: true,
            message: 'Chunk uploaded successfully',
            data: { fileName, chunkIndex }
        });
    });

    writeStream.on('error', (err) => {
        console.error(err);
        res.status(500).json({
            status: false,
            message: 'Upload failed',
            error: err.code
        });
    });
});


// =============================
// ✅ 2. GET UPLOADED CHUNKS (RESUME)
// =============================
app.get('/uploaded-chunks', (req, res) => {
    const { fileName } = req.query;

    if (!fileName) {
        return res.status(400).json({ error: 'fileName required' });
    }

    const chunkFolder = path.join(CHUNK_DIR, fileName);

    if (!fs.existsSync(chunkFolder)) {
        return res.json([]);
    }

    const files = fs.readdirSync(chunkFolder);
    const uploadedChunks = files.map(name => Number(name));

    res.json(uploadedChunks);
});


// =============================
// ✅ 3. MERGE CHUNKS
// =============================
app.post('/merge-chunks', async (req, res) => {

    const { fileName, totalChunks } = req.body;

    if (!fileName || totalChunks === undefined) {
        return res.status(400).json({ error: 'Missing data' });
    }

    const chunkFolder = path.join(CHUNK_DIR, fileName);
    const finalPath = path.join(UPLOAD_DIR, fileName);

    if (!fs.existsSync(chunkFolder)) {
        return res.status(400).json({ error: 'Chunks not found' });
    }

    // ✅ ensure uploads folder exists BEFORE writing
    if (!fs.existsSync(UPLOAD_DIR)) {
        fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }

    const writeStream = fs.createWriteStream(finalPath);

    try {
        for (let i = 0; i < totalChunks; i++) {

            const chunkPath = path.join(chunkFolder, String(i));

            if (!fs.existsSync(chunkPath)) {
                return res.status(400).json({ error: `Missing chunk ${i}` });
            }

            await new Promise((resolve, reject) => {
                const readStream = fs.createReadStream(chunkPath);
                readStream.pipe(writeStream, { end: false });

                readStream.on('end', resolve);
                readStream.on('error', reject);
            });
        }

        writeStream.end();

        writeStream.on('finish', () => {

            // cleanup chunks
            fs.rmSync(chunkFolder, { recursive: true, force: true });

            res.json({ status: 'file merged successfully' });
        });

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});


// =============================
// ✅ 4. VIDEO STREAM (PREVIEW)
// =============================
app.get('/video/:name', (req, res) => {

    const filePath = path.join(UPLOAD_DIR, req.params.name);

    if (!fs.existsSync(filePath)) {
        return res.status(404).send('File not found');
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (!range) {
        return res.status(400).send("Requires Range header");
    }

    const CHUNK_SIZE = 10 ** 6; // 1MB
    const start = Number(range.replace(/\D/g, ""));
    const end = Math.min(start + CHUNK_SIZE, fileSize - 1);

    const contentLength = end - start + 1;

    const headers = {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": contentLength,
        "Content-Type": "video/mp4",
    };

    res.writeHead(206, headers);

    const stream = fs.createReadStream(filePath, { start, end });
    stream.pipe(res);
});


// =============================
// ✅ 5. HEALTH CHECK
// =============================
app.get('/', (req, res) => {
    res.send('🚀 Video Upload & Streaming API Running');
});


// =============================
app.listen(3000, () => {
    console.log('Server running on http://localhost:3000');
});