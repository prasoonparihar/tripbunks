/** Draws made-up tickets in two common booking-site layouts, as PDFs and as screenshots. */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

export const SAMPLES = 'test-results/samples';

const mmt = (o: { route: string; no: string; from: string; dep: string; to: string; arr: string; day: string }) => `
  <body style="font:15px Arial;color:#333;width:850px;margin:30px">
  <div style="display:flex;justify-content:space-between"><b style="font-size:20px">Flight Booking</b><b style="font-size:20px">E-Ticket</b></div>
  <div style="display:flex;justify-content:space-between"><span>MakeMyTrip ID: NN0AAAA00AAAAAAA0000</span><span>Order # 400-0000000-0000000</span></div><hr>
  <h3>${o.route}</h3><div>Airbus A321</div><div style="display:flex;justify-content:space-between"><span>${o.no} Economy SAVER</span><span>PNR: <b>ABC123</b></span></div>
  <div style="display:flex;justify-content:space-between;margin-top:20px;font-size:26px"><span>${o.from} <b>${o.dep}</b></span><span style="font-size:15px">3h 45m<br>duration</span><span><b>${o.arr}</b> ${o.to}</span></div>
  <div style="display:flex;justify-content:space-between"><b>${o.day}</b><b>${o.day}</b></div>
  <table border="1" cellpadding="10" style="width:100%;margin-top:20px;border-collapse:collapse"><tr><th>Name</th><th>Seat</th><th>Status</th></tr><tr><td>Asha Test</td><td>No Seat</td><td>Confirmed</td></tr></table>
  <p>Check-in counters at all Airports open 2 hours before departure.</p></body>`;

const tripCom = `<body style="font:16px Arial;color:#222;width:700px;margin:40px"><h1>Itinerary</h1><h3>Booking Information</h3><p>Booking No. 1000000000000000</p>
  <h4>Phuket - Hyderabad</h4><h3>Flight Information</h3><h4>Phuket - Hyderabad</h4>
  <table cellpadding="8"><tr><td>Departure</td><td>14:15, October 19, 2027, Phuket International Airport I</td></tr><tr><td>Arrival</td><td>16:20, October 19, 2027, Rajiv Gandhi International Airport</td></tr><tr><td>Airline</td><td>IndiGo 6E1932</td></tr></table></body>`;

export default async function drawSamples(): Promise<void> {
  mkdirSync(SAMPLES, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 920, height: 700 }, deviceScaleFactor: 2 });
  const late = mmt({ route: 'Hyderabad → Bangkok', no: 'IndiGo 6E-1067', from: 'HYD', dep: '05:10', to: 'BKK', arr: '10:25', day: 'Sun, 17 Oct 2027' });
  await page.setContent(late);
  await page.pdf({ path: `${SAMPLES}/lands-17.pdf`, format: 'A4' });
  await page.setContent(tripCom);
  await page.pdf({ path: `${SAMPLES}/home-19.pdf`, format: 'A4' });
  await page.setContent(mmt({ route: 'Hyderabad → Bangkok', no: 'IndiGo 6E-1067', from: 'HYD', dep: '01:10', to: 'BKK', arr: '06:25', day: 'Thu, 14 Oct 2027' }));
  await page.screenshot({ path: `${SAMPLES}/lands-14.png` });
  await page.setContent('<body style="background:linear-gradient(orange,teal);height:600px;margin:0"></body>');
  await page.screenshot({ path: `${SAMPLES}/holiday.png` });
  await browser.close();
}
