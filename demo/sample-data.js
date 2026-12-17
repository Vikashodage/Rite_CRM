/* Made-up businesses and people for trying the app. Used by `npm run seed` (real
   server) and by the preview page (demo/mock-api.js). Any match with a real
   business is a coincidence.
   Dates are days from today: 0 = today, 1 = tomorrow, -2 = two days ago. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.RITE_SAMPLE = make();
})(this, () => ({
  users: [
    // Salespeople log in with their mobile number and PIN.
    { username: 'ravi', name: 'Ravi Patil', pin: '482913', mobile: '9822000001', city: 'Mumbai' },
    { username: 'priya', name: 'Priya Deshmukh', pin: '731846', mobile: '9822000002', city: 'Pune' },
  ],
  // `visits` are oldest first. The last visit's status and next step become the lead's current ones.
  // `amount` is the quotation in rupees; `reason` is why a lead said no.
  // `answer` is what the customer said: ready (Ready to buy, Hot for a week), interested or deciding
  // (Interested, Still deciding: Warm for 21 days) or maybe (Maybe later, Cold). Leads without one
  // show as Not rated.
  // kind 'note' is a moved date (no visit or call), like the app writes when a setup is rescheduled.
  leads: [
    // ---- Ravi, Mumbai ----
    {
      by: 'ravi', name: 'Spice Route Kitchen', type: 'Restaurant', outlets: 3,
      area: 'Powai', sub_area: 'Hiranandani Gardens', address: 'Shop 4, Glen Croft building',
      owner: ['Arjun Mehta', '9820011101'], manager: ['Sameer Khan', '9820011102'],
      visits: [
        { ago: -6, kind: 'visit', met: 'manager', said: 'Manager likes the idea. Owner decides, comes in on weekdays after 6 pm.', status: 'interested', answer: 'interested',
          next: { in: -2, type: 'visit', note: 'Meet the owner' } },
        { ago: -2, kind: 'visit', demo: 'done', met: 'owner', said: 'Owner saw the billing demo. Wants one price for all 3 outlets. Asked us to send it this evening.', status: 'interested', answer: 'ready',
          next: { in: 0, time: '18:30', type: 'call', note: 'Send quotation' } },
      ],
    },
    {
      by: 'ravi', name: 'Brew Street Cafe', type: 'Cafe', outlets: 1,
      area: 'Powai', sub_area: 'Chandivali Farm Road', business: '02228470011',
      manager: ['Rohan D’Souza', null],
      visits: [
        { ago: -1, kind: 'visit', met: 'manager', said: 'Manager would not give his number. Owner comes on Saturdays only. Left a brochure.', status: 'interested', answer: 'interested',
          next: { in: 1, type: 'visit', note: 'Meet the owner' } },
      ],
    },
    {
      by: 'ravi', name: 'Lakeview Residency', type: 'Hotel', outlets: 1,
      area: 'Powai', sub_area: 'Saki Vihar Road', owner: ['Vikram Shetty', '9820011103'],
      visits: [
        { ago: -21, kind: 'visit', demo: 'done', met: 'owner', said: 'Running 40 rooms on Excel. Interested in front desk and billing together.', status: 'interested', answer: 'interested' },
        { ago: -17, kind: 'call', met: 'owner', said: 'Sent the quotation on WhatsApp. He will discuss with his partner.', status: 'quotation_sent', amount: 85000, answer: 'ready',
          next: { in: -10, type: 'call', note: 'Close the deal' } },
        { ago: -3, kind: 'call', met: 'owner', said: 'Partner still abroad. Asked us to call again on Monday.', answer: 'interested',
          next: { in: 3, type: 'call', note: 'Close the deal' } },
      ],
    },
    {
      by: 'ravi', name: 'Iron Den Fitness', type: 'Gym', outlets: 2,
      area: 'Thane', sub_area: 'Ghodbunder Road', manager: ['Kunal Joshi', '9820011104'], staff: ['Front desk', '9820011105'],
      visits: [
        { ago: -6, kind: 'visit', met: 'manager', said: 'Using paper registers for 600 members. Manager keen, owner decides.', status: 'interested', answer: 'ready',
          next: { in: -2, type: 'visit', note: 'Meet the owner' } },
      ],
    },
    {
      by: 'ravi', name: 'Glow Salon', type: 'Salon', outlets: 4,
      area: 'Thane', sub_area: 'Naupada', owner: ['Neha Kapoor', '9820011106'],
      visits: [
        { ago: -12, kind: 'visit', demo: 'done', met: 'owner', said: 'Wants appointment booking and staff commission report.', status: 'interested', answer: 'ready',
          next: { in: -9, type: 'visit', note: 'Close the deal' } },
        { ago: -9, kind: 'visit', demo: 'done', met: 'owner', said: 'Signed for all 4 outlets. Start setup at the Naupada branch first.', status: 'converted', amount: 160000,
          next: { in: -4, time: '11:00', type: 'visit', note: 'Setup' } },
        { ago: -5, kind: 'note', met: null, said: 'Setup moved: the Naupada branch is being painted.', next: { in: -1, time: '11:00', type: 'visit', note: 'Setup' } },
        { ago: -2, kind: 'note', met: null, said: 'Setup moved: billing counter not delivered yet.', next: { in: 1, time: '11:00', type: 'visit', note: 'Setup' } },
      ],
    },
    {
      by: 'ravi', name: 'Sai Krupa Lodge', type: 'Lodge', outlets: 1,
      area: 'Thane', sub_area: 'Station Road', business: '02225401122', staff: ['Reception', null],
      visits: [
        { ago: -4, kind: 'visit', met: 'staff', said: 'Owner is happy with the register. Not interested for now.', status: 'not_interested', reason: 'Happy with manual / register' },
      ],
    },
    {
      by: 'ravi', name: 'Royal Biryani House', type: 'Restaurant', outlets: 6,
      area: 'Thane', sub_area: 'Majiwada', owner: ['Imran Shaikh', '9820011107'],
      visits: [
        { ago: -10, kind: 'visit', demo: 'done', met: 'owner', said: 'Big chain, 6 outlets. Unhappy with current software support.', status: 'interested', answer: 'ready',
          next: { in: -7, type: 'call', note: 'Send quotation' } },
        { ago: -7, kind: 'call', met: 'owner', said: 'Quotation sent for 6 outlets with a central kitchen.', status: 'quotation_sent', amount: 340000, answer: 'ready',
          next: { in: -3, type: 'visit', note: 'Close the deal' } },
        { ago: -2, kind: 'visit', demo: 'done', met: 'owner', said: 'Agreed on the plan. Wants 10% off for 6 outlets. Final word after he talks to his brother.', status: 'closing', amount: 306000, answer: 'ready',
          next: { in: -1, type: 'call', note: 'Close the deal' } },
      ],
    },
    {
      by: 'ravi', name: 'Tandoor Nights', type: 'Restaurant', outlets: 2,
      area: 'Mulund', sub_area: 'LBS Marg', owner: ['Harpreet Singh', '9820011108'],
      visits: [
        { ago: -3, kind: 'visit', met: 'owner', said: 'Asked for a live demo when the dinner staff is in.', status: 'interested', answer: 'interested',
          next: { in: 0, time: '16:00', type: 'visit', note: 'Give demo' } },
      ],
    },
    {
      by: 'ravi', name: 'Fresh Bake Cafe', type: 'Cafe', outlets: 1,
      area: 'Mulund', sub_area: 'Mulund West station road', manager: ['Anita Rao', '9820011109'],
      visits: [
        { ago: 0, kind: 'visit', met: 'manager', said: 'Small cafe, price sensitive. Call next week after salary day.', status: 'interested', answer: 'maybe',
          next: { in: 7, type: 'call' } },
      ],
    },
    {
      by: 'ravi', name: 'Zen Spa', type: 'Spa', outlets: 1,
      area: 'Mulund', sub_area: 'Panch Rasta', owner: ['Meera Iyer', '9820011110'],
      visits: [
        { ago: -20, kind: 'visit', demo: 'done', met: 'owner', said: 'Signed up.', status: 'converted', amount: 38000,
          next: { in: -14, time: '12:00', type: 'visit', note: 'Setup' } },
        { ago: -14, kind: 'visit', met: 'owner', said: 'Setup done, staff trained.', status: 'onboarded', amount: 38000 },
      ],
    },
    {
      by: 'ravi', name: 'Mulund Darbar', type: 'Restaurant', outlets: 1,
      area: 'Mulund', sub_area: 'Nahur Road', owner: ['Suresh Gupta', '9820011111'],
      visits: [
        { ago: -11, kind: 'visit', demo: 'done', met: 'owner', said: 'Liked it but our price is double what he pays now.', status: 'not_interested', reason: 'Price too high' },
      ],
    },
    // ---- Priya, Pune ----
    {
      by: 'priya', name: 'Misal Corner', type: 'Restaurant', outlets: 2,
      area: 'Kothrud', sub_area: 'Karve Road', owner: ['Prakash More', '9833011111'],
      visits: [
        { ago: -3, kind: 'visit', met: 'owner', said: 'Wants a quotation for both outlets with a kitchen display.', status: 'interested', answer: 'ready',
          next: { in: 0, type: 'call', note: 'Send quotation' } },
      ],
    },
    {
      by: 'priya', name: 'Peak Fitness Studio', type: 'Gym', outlets: 1,
      area: 'Baner', sub_area: 'Baner Road', manager: ['Sneha Kulkarni', '9833011112'],
      visits: [
        { ago: -1, kind: 'visit', met: 'manager', said: 'Owner back from Goa tomorrow. Manager will set a meeting.', status: 'interested', answer: 'interested',
          next: { in: 1, type: 'visit', note: 'Meet the owner' } },
      ],
    },
    {
      by: 'priya', name: 'Green Bean Cafe', type: 'Cafe', outlets: 5,
      area: 'Koregaon Park', sub_area: 'Lane 6', owner: ['Farhan Khan', '9833011113'],
      visits: [
        { ago: -9, kind: 'visit', demo: 'done', met: 'owner', said: 'Quotation shared for 5 outlets. Comparing with one more vendor.', status: 'quotation_sent', amount: 210000, answer: 'deciding',
          next: { in: -1, type: 'call', note: 'Close the deal' } },
        { ago: -1, kind: 'call', met: 'owner', said: 'Down to us and one other vendor. Wants one month of free support to sign.', status: 'closing', answer: 'ready',
          next: { in: 3, type: 'visit', note: 'Close the deal' } },
      ],
    },
    {
      by: 'priya', name: 'Hotel Shivneri Inn', type: 'Hotel', outlets: 1,
      area: 'Kothrud', sub_area: 'Paud Road', owner: ['Sunil Jadhav', '9833011114'],
      visits: [
        { ago: -8, kind: 'visit', demo: 'done', met: 'owner', said: 'Paid the advance. Setup on the weekend.', status: 'converted', amount: 45000,
          next: { in: -1, time: '10:00', type: 'visit', note: 'Setup' } },
      ],
    },
    {
      by: 'priya', name: 'Bodhi Spa', type: 'Spa', outlets: 1,
      area: 'Koregaon Park', sub_area: 'North Main Road', business: '02026150099', staff: ['Reception', null],
      visits: [
        { ago: -5, kind: 'call', met: 'staff', said: 'Reception asked us to call the manager on Monday.', status: 'interested', answer: 'maybe',
          next: { in: -1, type: 'call' } },
      ],
    },
    {
      by: 'priya', name: 'Style Studio', type: 'Salon', outlets: 2,
      area: 'Baner', sub_area: 'Balewadi High Street', owner: ['Kavya Nair', '9833011115'],
      visits: [
        { ago: 0, kind: 'visit', demo: 'done', met: 'owner', said: 'Liked the demo video. Call tomorrow after lunch.', status: 'interested', answer: 'ready',
          next: { in: 1, time: '14:00', type: 'call', note: 'Give demo' } },
      ],
    },
    {
      by: 'priya', name: 'Pulse Gym', type: 'Gym', outlets: 3,
      area: 'Kothrud', sub_area: 'DP Road', manager: ['Nikhil Pawar', '9833011116'],
      visits: [
        { ago: -6, kind: 'visit', met: 'manager', said: 'Signed a 2-year contract with another company last month.', status: 'not_interested', reason: 'Using another provider' },
      ],
    },
    {
      // Lost touch: the call was due five weeks ago and nobody followed up.
      by: 'priya', name: 'Annapurna Bhojanalay', type: 'Restaurant', outlets: 1,
      area: 'Kothrud', sub_area: 'Karve Road', owner: ['Sunil Jagtap', '9833011121'],
      visits: [
        { ago: -48, kind: 'visit', demo: 'done', met: 'owner', said: 'Saw the demo. Will decide after the festival season.', status: 'interested', answer: 'interested',
          next: { in: -35, type: 'call', note: 'Revisit' } },
      ],
    },
    {
      // No next step and Not rated: an older lead saved before follow-ups and answers were required.
      by: 'priya', name: 'Chai Katta', type: 'Cafe', outlets: 2,
      area: 'Baner', sub_area: 'Baner Road', owner: ['Rahul Shinde', '9833011122'],
      visits: [
        { ago: -12, kind: 'visit', met: 'owner', said: 'Interested, but wants to see menu printing first.', status: 'interested' },
      ],
    },
  ],
}));
