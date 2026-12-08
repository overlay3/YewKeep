import json, time
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse
prices = {}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type','application/json'); self.send_header('content-length',str(len(b))); self.end_headers(); self.wfile.write(b)
    def rec(self, body):
        with open('/tmp/stripe.log','a') as f: f.write(f"{self.command} {self.path} {body}\n")
    def do_GET(self):
        u = urlparse(self.path); q = parse_qs(u.query); self.rec('')
        if u.path == '/v1/prices':
            k = q.get('lookup_keys[0]', [''])[0]; return self.send({'data': [{'id': prices[k]}] if k in prices else []})
        if u.path == '/v1/invoices': return self.send({'data': [{'number': 'YK-0001', 'total': 99000, 'status': 'open', 'due_date': int(time.time()) + 30*86400, 'created': int(time.time()), 'hosted_invoice_url': 'https://invoice.stripe.test/i/1', 'invoice_pdf': ''}]})
        self.send({'error': {'message': 'not found'}}, 404)
    def do_POST(self):
        n = int(self.headers.get('content-length', 0)); body = self.rfile.read(n).decode(); self.rec(body); f = parse_qs(body); p = urlparse(self.path).path
        if self.headers.get('authorization') != 'Bearer sk_test_mock': return self.send({'error': {'message': 'bad key'}}, 401)
        if p == '/v1/prices': k = f['lookup_key'][0]; prices[k] = 'price_' + k; return self.send({'id': prices[k]})
        if p.startswith('/v1/customers'): return self.send({'id': 'cus_mock1'})
        if p == '/v1/checkout/sessions': return self.send({'url': 'https://checkout.stripe.test/c/pay/cs_mock'})
        if p == '/v1/subscriptions': return self.send({'id': 'sub_mock1', 'status': 'trialing'})
        if p == '/v1/billing_portal/sessions': return self.send({'url': 'https://billing.stripe.test/p/session'})
        self.send({'error': {'message': 'not found'}}, 404)
HTTPServer(('127.0.0.1', 12111), H).serve_forever()
