// Console report: electricity vs heating degree days (base 15.5C).
import { localDate } from "./store.mjs";

const HDD_BASE = 15.5;

export function report(db) {
  // Check if weather_daily table exists
  const hasWeatherDaily = db
    .prepare(
      `
    SELECT name FROM sqlite_master WHERE type='table' AND name='weather_daily'
  `,
    )
    .get();

  console.log(
    "\nMonthly (electricity in; kWh per heating degree day, lower = better)",
  );

  if (hasWeatherDaily) {
    // Use weather_daily table (direct API averages)
    console.table(
      db
        .prepare(
          `
      SELECT m.month, m.heating_kwh AS heating, m.dhw_kwh AS dhw,
             ROUND(AVG(wd.temp_mean), 1) AS avg_temp,
             ROUND(SUM(MAX(0, ${HDD_BASE} - wd.temp_mean)), 0) AS hdd,
             ROUND(m.heating_kwh / NULLIF(SUM(MAX(0, ${HDD_BASE} - wd.temp_mean)), 0), 2) AS heating_per_hdd
      FROM energy_monthly m 
      LEFT JOIN weather_daily wd ON substr(wd.date, 1, 7) = m.month
      GROUP BY m.month ORDER BY m.month
    `,
        )
        .all(),
    );

    console.log("\nLast 14 complete days");
    console.table(
      db
        .prepare(
          `
      SELECT e.date, e.heating_kwh AS heating, e.dhw_kwh AS dhw, 
             ROUND(wd.temp_mean, 1) AS mean_outdoor_c,
             ROUND(MAX(0, ${HDD_BASE} - wd.temp_mean), 1) AS hdd,
             ROUND(e.heating_kwh / NULLIF(MAX(0, ${HDD_BASE} - wd.temp_mean), 0), 2) AS heating_per_hdd
      FROM energy_daily e 
      LEFT JOIN weather_daily wd ON wd.date = e.date
      WHERE e.date < ? ORDER BY e.date DESC LIMIT 14
    `,
        )
        .all(localDate()),
    );
  } else {
    // Fallback to hourly data
    const DM = `WITH dm AS (SELECT substr(ts,1,10) d, AVG(temp_c) mean_c, COUNT(*) n FROM weather_hourly GROUP BY 1 HAVING n >= 20)`;

    console.table(
      db
        .prepare(
          `${DM}
      SELECT m.month, m.heating_kwh AS heating, m.dhw_kwh AS dhw,
             ROUND(SUM(MAX(0, ${HDD_BASE} - dm.mean_c)), 0) AS hdd,
             ROUND(m.heating_kwh / NULLIF(SUM(MAX(0, ${HDD_BASE} - dm.mean_c)), 0), 2) AS heating_per_hdd
      FROM energy_monthly m LEFT JOIN dm ON substr(dm.d,1,7) = m.month
      GROUP BY m.month ORDER BY m.month`,
        )
        .all(),
    );

    console.log("\nLast 14 complete days");
    console.table(
      db
        .prepare(
          `${DM}
      SELECT e.date, e.heating_kwh AS heating, e.dhw_kwh AS dhw, ROUND(dm.mean_c, 1) AS mean_outdoor_c,
             ROUND(MAX(0, ${HDD_BASE} - dm.mean_c), 1) AS hdd,
             ROUND(e.heating_kwh / NULLIF(MAX(0, ${HDD_BASE} - dm.mean_c), 0), 2) AS heating_per_hdd
      FROM energy_daily e LEFT JOIN dm ON dm.d = e.date
      WHERE e.date < ? ORDER BY e.date DESC LIMIT 14`,
        )
        .all(localDate()),
    );
  }
}
