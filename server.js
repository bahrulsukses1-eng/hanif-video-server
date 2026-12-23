
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

const app = express();
const PORT = process.env.PORT || 10000;

app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || false
}));

const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 50 * 1024 * 1024 }
});

let busy = false;

function removeFile(file) {
  if (file) {
    fs.promises.unlink(file).catch(() => {});
  }
}

app.get("/", (req, res) => {
  res.json({
    app: "HANIF VIDEO HD",
    status: "online"
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.post("/process", (req, res) => {
  upload.single("video")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        error: err.message
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: "Video belum dipilih."
      });
    }

    const input = req.file.path;
    const output = path.join(
      os.tmpdir(),
      crypto.randomUUID() + ".mp4"
    );

    const cleanup = () => {
      removeFile(input);
      removeFile(output);
    };

    if (busy) {
      cleanup();
      return res.status(429).json({
        error: "Server lagi ngolah video liyane. Coba maneh mengko."
      });
    }

    busy = true;

    const quality = req.body.quality === "1080" ? 1080 : 720;
    const width = Math.floor((quality * 9 / 16) / 2) * 2;

    const args = [
      "-i", input,
      "-map", "0:v:0",
      "-map", "0:a?",
      "-vf",
      `scale=${width}:${quality}:force_original_aspect_ratio=decrease,pad=${width}:${quality}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`,
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-crf", "21",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", "128k",
      "-movflags", "+faststart",
      "-y", output
    ];

    let stderr = "";
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      busy = false;
      cleanup();
    };

    const timer = setTimeout(() => {
      if (child && !finished) {
        child.kill("SIGKILL");
      }
    }, 180000);

    const child = spawn("ffmpeg", args);

    child.stderr.on("data", data => {
      stderr = (stderr + data.toString()).slice(-5000);
    });

    child.on("error", error => {
      clearTimeout(timer);
      finish();

      if (!res.headersSent) {
        res.status(500).json({
          error: "FFmpeg ora bisa mlaku: " + error.message
        });
      }
    });

    child.on("close", code => {
      clearTimeout(timer);

      if (finished) return;

      if (code !== 0 || !fs.existsSync(output)) {
        finish();

        if (!res.headersSent) {
          res.status(500).json({
            error: "Gagal ngolah video. Priksa format video."
          });
        }
        return;
      }

      res.download(
        output,
        "HANIF-VIDEO-HD.mp4",
        error => {
          finish();

          if (error && !res.headersSent) {
            res.status(500).json({
              error: "Gagal ngirim asil video."
            });
          }
        }
      );
    });

    res.on("close", () => {
      if (!res.writableEnded && !finished) {
        clearTimeout(timer);
        child.kill("SIGKILL");
        finish();
      }
    });
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("HANIF VIDEO HD server aktif ing port " + PORT);
});
