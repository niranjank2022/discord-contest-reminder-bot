import express from "express";
import { Client, GatewayIntentBits } from "discord.js";
import fetch from "node-fetch";
import { MongoClient } from "mongodb";
import dotenv from "dotenv";

dotenv.config();

console.debug("DISCORD_CHANNEL_ID:", process.env.DISCORD_CHANNEL_ID);
console.debug(
  "DISCORD_TOKEN:",
  process.env.DISCORD_TOKEN ? "loaded" : "missing"
);
console.debug("MONGODB_URI:", process.env.MONGODB_URI ? "loaded" : "missing");

const app = express();
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
});
const mongoClient = new MongoClient(process.env.MONGODB_URI);

let remindersCollection;

// Keep server alive for Railway/Render
app.get("/", (req, res) => {
  res.send("Bot is running!");
});
app.listen(process.env.PORT, () =>
  console.log(`✅ Express server on port ${process.env.PORT}`)
);

// CList API endpoint
const CLIST_URL = `https://clist.by/api/v2/contest/?username=${process.env.CLIST_USERNAME}&api_key=${process.env.CLIST_API_KEY}&resource__in=leetcode.com,codeforces.com&upcoming=true&format=json`;

const ONE_HOUR = 60 * 60 * 1000;
const ONE_DAY = 24 * ONE_HOUR;

async function fetchContests() {
  try {
    const res = await fetch(CLIST_URL);
    const data = await res.json();
    return data.objects || [];
  } catch (err) {
    console.error("❌ Fetch error:", err);
    return [];
  }
}

async function checkAndSendReminders() {
  const contests = await fetchContests();
  const now = Date.now();

  for (const contest of contests) {
    const startTime = new Date(contest.start + "Z").getTime();
    const reminders = [
      { time: startTime - ONE_DAY, label: "tomorrow" },
      { time: startTime - ONE_HOUR, label: "in 1 hour" },
    ];

    for (const { time, label } of reminders) {
      const reminderId = `${contest.id}-${label}`;
      const exists = await remindersCollection.findOne({ reminderId });
      if (exists) continue;

      if (time <= now && now <= time + 5 * 60 * 1000) {
        const forumChannel = await client.channels.fetch(
          process.env.DISCORD_CHANNEL_ID
        );

        const startTime = toISTWithAMPM(contest.start + "Z");
        const endTime = toISTWithAMPM(contest.end + "Z");
        await forumChannel.threads.create({
          name: `⏰ Reminder: ${contest.event}  |  🕒 ${startTime} – ${endTime}`,
          autoArchiveDuration: 1440,
          reason: "Contest reminder",
          message: `⏰ **${contest.event}** starts ${label}!\n\n🗓️ Start: ${startTime}\n🗓️ End: ${endTime}\n\n🔗 [Contest Link](${contest.href})\n\nGood luck! 🚀`,
        });

        await remindersCollection.insertOne({ reminderId, sentAt: new Date() });
      }
    }
  }
}

function toISTWithAMPM(utcDateStr) {
  const date = new Date(utcDateStr);
  return (
    date.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }) + " IST"
  );
}

client.once("ready", async () => {
  console.log(`🤖 Logged in as ${client.user.tag}`);
  await mongoClient.connect();
  remindersCollection = mongoClient.db("contest_bot").collection("reminders");
  setInterval(checkAndSendReminders, 10 * 1000); // every minute
});

client.login(process.env.DISCORD_TOKEN);
