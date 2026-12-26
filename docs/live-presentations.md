# Live presentations

**Present Live** lets one person demonstrate the running Playground to invited viewers. The presenter selects a tab or window and can enable their microphone. Viewers open a link and watch without starting Joomla or granting screen or microphone access.

The presenter keeps the only working site. Native WebRTC carries the picture and optional microphone audio directly where possible, with TURN as a fallback. A separate Cloudflare Worker coordinates the room. The existing HTTP download Worker remains independent.

Forks can disable presentations, use the shared service or supply their own signaling and connectivity settings. Only public settings belong in a Pages build. Long-lived TURN credentials stay on the service.

This feature does not send a site archive, grant remote input or replicate files and databases. Presenters can use the existing Download action independently.
