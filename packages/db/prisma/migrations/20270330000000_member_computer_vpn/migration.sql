-- A member's own computer with a private bot was made without the bot's VPN and Kill Switch.
UPDATE "computers" member
SET "vpnProfile" = computer."vpnProfile",
    "vpnLocked" = computer."vpnLocked",
    "vpnFallbackProfiles" = computer."vpnFallbackProfiles",
    "vpnAutoFallback" = computer."vpnAutoFallback"
FROM "bots" bot
JOIN "computers" computer ON computer."id" = bot."computerId"
WHERE member."scope" = 'member'
  AND member."memberBotId" = bot."id"
  AND (computer."vpnProfile" IS NOT NULL OR computer."vpnLocked");
