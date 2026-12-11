#!/usr/bin/env python3
# Stands in for Bugsnag during scripts/bugsnag_device_check.sh: appends one JSON line per reported event to the given file.
import gzip
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

port, events_file = int(sys.argv[1]), sys.argv[2]


class Receiver(BaseHTTPRequestHandler):
    def do_GET(self):  # health check from the script
        self.send_response(200 if self.path == '/health' else 404)
        self.end_headers()

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        if self.headers.get('Content-Encoding') == 'gzip':
            body = gzip.decompress(body)
        if self.path.startswith('/notify'):
            for event in json.loads(body).get('events', []):
                error = (event.get('exceptions') or [{}])[0]
                line = {'errorClass': error.get('errorClass'), 'message': error.get('message'),
                        'type': error.get('type'), 'unhandled': event.get('unhandled')}
                with open(events_file, 'a') as f:
                    f.write(json.dumps(line) + '\n')
        self.send_response(202)
        self.end_headers()

    def log_message(self, *args):
        pass


ThreadingHTTPServer(('127.0.0.1', port), Receiver).serve_forever()
