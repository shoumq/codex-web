"""Offline checks for supported file formats and limits."""
import base64
import io
from pathlib import Path
import sys
import zipfile

from fastapi import HTTPException
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Upload
from studio_tools import attachments


def upload(name, data):
    return Upload(name=name, data=base64.b64encode(data).decode())


pdf = io.BytesIO()
writer = PdfWriter()
page = writer.add_blank_page(width=200,height=100)
font = DictionaryObject({NameObject("/Type"): NameObject("/Font"),NameObject("/Subtype"): NameObject("/Type1"),
                         NameObject("/BaseFont"): NameObject("/Helvetica")})
page[NameObject("/Resources")]=DictionaryObject({NameObject("/Font"):DictionaryObject({NameObject("/F1"):font})})
text = DecodedStreamObject()
text.set_data(b"BT /F1 12 Tf 12 50 Td (Hello Studio) Tj ET")
page[NameObject("/Contents")] = text
writer.write(pdf)
doc = io.BytesIO()
with zipfile.ZipFile(doc,"w") as archive:
    archive.writestr("word/document.xml",'<w:document xmlns:w="urn:test"><w:p><w:r><w:t>Привет</w:t></w:r></w:p></w:document>')
files = attachments([upload("guide.pdf",pdf.getvalue()),upload("guide.docx",doc.getvalue()),
                     upload("code.py",b"print(1)")])
assert files[0]["text"].strip()=="Hello Studio"
assert files[1]["text"]=="Привет"
assert files[2]["text"]=="print(1)"
for name, data in [("binary", b"\0abc"),("large.txt", b"a"*60001),("../a",b"test"),("bad.docx",b"invalid")]:
    try:
        attachments([upload(name,data)])
    except HTTPException as exc:
        assert exc.status_code in (400,413,415)
    else:
        raise AssertionError(name)
print("PASS PDF, DOCX, code, rejected invalid and oversized attachments")
