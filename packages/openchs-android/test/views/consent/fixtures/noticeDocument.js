// The notice-v1 Health sample's English document (abridged), as avni-server builds it (avni-server#1142).
const contact = ["Asha Trust", "Ravi Kumar", "Data Protection Officer", "+919876543210", "dpo@ashatrust.org", "https://ashatrust.org"];

export const sections = [
    {heading: "Before we register you", paragraphs: ["Asha Trust is asking for your permission to collect and use your personal information. Please listen carefully. You can say no."], items: []},
    {heading: "What we collect and why", paragraphs: [], items: []},
    {heading: "Screening and early detection", paragraphs: [
        "We check you for early signs of: Oral cancer or Breast cancer.",
        "This covers: Person registration, Screening.",
        "Information: Full name, Age or date of birth, Phone number, Ration shop visits",
        "We take photos as part of this."], items: []},
    {heading: "Who we share it with", paragraphs: ["We share your information only with:"],
        items: ["Samanvay Research and Development Foundation, which runs the Avni app and stores the information for us. It cannot use it for anything else."]},
    {heading: "How long we keep it", paragraphs: ["We keep your information for 5 years after your last visit. After that we delete it, unless a law requires us to keep it longer."], items: []},
    {heading: "Withdrawing consent", paragraphs: ["You can withdraw your consent at any time, and it is as easy as giving it: tell your ASHA or call us."], items: []},
    {heading: "Your rights", paragraphs: ["You can: ... To do this: tell your ASHA or call us. We will reply within 30 days."], items: []},
    {heading: "Complaints", paragraphs: ["If you have a complaint, contact us first. ..."], items: []},
    {heading: "Contact", paragraphs: [], items: contact},
    {heading: null, paragraphs: ["Notice version 2026.1.0 · Person · Asha Trust"], items: []}
];

export const withdrawalSections = [
    {heading: "Withdrawing your consent", paragraphs: [
        "If you withdraw, we will stop collecting new information and stop the services that need it.",
        "You can give your consent again at any time."], items: []},
    {heading: "Contact", paragraphs: [], items: contact}
];

export const hindiSections = [
    {heading: "पंजीकरण से पहले", paragraphs: ["आशा ट्रस्ट आपकी अनुमति मांग रहा है।"], items: []}
];
