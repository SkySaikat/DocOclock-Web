"""Local, unsigned pilot poster. Uses ReportLab's QR encoder; no network or uploads."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.graphics import renderPDF
from reportlab.lib.utils import simpleSplit
out=Path('docs/pilot/DRAFT-CHAMBER-POSTER.pdf');out.parent.mkdir(parents=True,exist_ok=True)
c=canvas.Canvas(str(out),pagesize=(595,842));c.setTitle('DocOclock draft pilot chamber poster')
c.setFillColor(HexColor('#f4f8f5'));c.rect(0,0,595,842,fill=1,stroke=0)
c.setFillColor(HexColor('#276747'));c.roundRect(35,657,525,145,18,fill=1,stroke=0)
c.setFillColor(HexColor('#ffffff'));c.setFont('Helvetica-Bold',18);c.drawString(58,765,'DocOclock')
c.setFont('Helvetica-Bold',32);c.drawString(58,718,'Book from home.')
c.setFont('Helvetica',24);c.drawString(58,680,'Track your serial live.')
c.setFillColor(HexColor('#22342a'));c.setFont('Helvetica-Bold',27);c.drawCentredString(297,605,'First 5 eligible serials free')
c.setFont('Helvetica',16);c.drawCentredString(297,575,'Then BDT 20 per online serial')
c.setFont('Helvetica',13);c.drawCentredString(297,550,'Consultation fee is separate and paid at the chamber.')
qr=QrCodeWidget('https://dococlock.netlify.app/patient/doctors');bounds=qr.getBounds();size=190
scale=size/(bounds[2]-bounds[0]);drawing=Drawing(size,size,transform=[scale,0,0,scale,0,0]);drawing.add(qr);renderPDF.draw(drawing,c,202,328)
c.setFont('Helvetica-Bold',15);c.drawCentredString(297,301,'Scan to find your doctor')
c.setFont('Helvetica',11);c.drawCentredString(297,280,'dococlock.netlify.app/patient/doctors')
lines=["Paying never gives queue priority. Walk-in and phone serials stay free.","The first-five allowance is tied to your verified account/mobile and expires", "six months after account creation. Family bookings share the account allowance.","See the approved cancellation policy for credits and late/no-show rules."]
c.setFont('Helvetica',11)
for i,line in enumerate(lines):c.drawCentredString(297,237-i*17,line)
c.setFont('Helvetica-Bold',13);c.drawString(45,139,'Chamber: ____________________   Support: ____________________')
c.setFillColor(HexColor('#7b4c11'));c.setFont('Helvetica-Bold',11);c.drawCentredString(297,91,'DRAFT — NOT A LIVE OFFER')
c.setFont('Helvetica',10);c.drawCentredString(297,73,'Activate only after verification, payment/policy approval and support setup.')
c.drawCentredString(297,56,'Complete chamber/support details and replace the directory QR if using a chamber link.')
c.save();print(out)
