import http.client
import json
import os
import socket
import subprocess
import sys
import threading
import unittest
from unittest.mock import patch

from options_lab.__main__ import main as options_lab_main
from options_lab.fixtures import START, fixture, iso
from options_lab.server import Handler, LoopbackHTTPServer
from options_lab.marketdata import convert_marketdata
from options_lab.provider_fixtures import marketdata_fixture


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


class LocalAPITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server=LoopbackHTTPServer(0,QuietHandler)
        cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown();cls.server.server_close();cls.thread.join()

    def request(self,path,method="GET",body=None,headers=None):
        connection=http.client.HTTPConnection("127.0.0.1",self.server.server_port,timeout=5)
        connection.request(method,path,body=body,headers=headers or {})
        response=connection.getresponse()
        status=response.status;data=response.read();connection.close()
        return status,json.loads(data)

    def test_health_exposes_execution_absence(self):
        status,data=self.request("/api/health")
        self.assertEqual(status,200)
        self.assertEqual(data["execution"],"absent")
        self.assertTrue(data["paper_only"])

    def test_idle_connection_does_not_block_other_requests(self):
        # Browsers may open a spare connection and send nothing on it.
        with socket.create_connection(("127.0.0.1",self.server.server_port)):
            status,_=self.request("/api/health")
        self.assertEqual(status,200)

    def test_no_order_endpoint(self):
        status,_=self.request("/api/order","POST",'{}',{"Content-Type":"application/json"})
        self.assertEqual(status,404)

    def test_analyze_import_and_fail_closed(self):
        body=json.dumps({"dataset":fixture("rally"),"at":iso(START),"quantity":1,"policy":{}})
        status,data=self.request("/api/analyze","POST",body,{"Content-Type":"application/json"})
        self.assertEqual(status,200)
        self.assertGreater(data["comparison"]["eligible_count"],0)
        self.assertTrue(data["replay"]["paper_only"])
        status,data=self.request("/api/analyze","POST",'{"dataset": null}',{"Content-Type":"application/json"})
        self.assertEqual(status,400)
        self.assertIn("error",data)

    def test_cross_origin_and_host_rejected(self):
        body='{}'
        status,_=self.request("/api/analyze","POST",body,{"Content-Type":"application/json","Origin":"https://evil.invalid"})
        self.assertEqual(status,403)
        status,_=self.request("/api/health",headers={"Host":"evil.invalid"})
        self.assertEqual(status,403)

    def test_offline_provider_import_stays_observation_only_in_dashboard_api(self):
        packet,manifest=marketdata_fixture("latest_eod")
        dataset=convert_marketdata(packet,manifest)["dataset"]
        body=json.dumps({"dataset":dataset,"at":manifest["retrieved_at"],"quantity":1,"policy":{"max_quote_age_seconds":1000000}})
        status,data=self.request("/api/analyze","POST",body,{"Content-Type":"application/json"})
        self.assertEqual(status,200)
        self.assertEqual(data["comparison"]["error"],"OBSERVATION_ONLY_DATA")
        self.assertEqual(data["replay"]["open_positions"],[])
        self.assertIn("no performance backtest",data["replay"]["label"])

    def test_invalid_json_duplicate_keys_and_size(self):
        for body in ('{','{"dataset":null,"dataset":null}'):
            status,_=self.request("/api/analyze","POST",body,{"Content-Type":"application/json"})
            self.assertEqual(status,400)
        status,_=self.request("/api/analyze","POST",'{}',{"Content-Type":"text/plain"})
        self.assertEqual(status,415)
        status,_=self.request("/api/analyze","POST",'',{"Content-Type":"application/json","Content-Length":"3000000"})
        self.assertEqual(status,413)

    def test_no_local_file_exposure(self):
        status,_=self.request("/../requirements.txt")
        self.assertEqual(status,404)
        status,_=self.request("/.venv/pyvenv.cfg")
        self.assertEqual(status,404)

    def test_input_beyond_the_pricing_model_gets_an_error_response(self):
        for rate,dividend_yield in ((.5,.5),(0,.5),(.5,0)):
            with self.subTest(rate=rate,dividend_yield=dividend_yield):
                dataset=fixture("rally")
                dataset["events"]=dataset["settlements"]=[]
                for snapshot in dataset["snapshots"]:
                    snapshot.update(rate=rate,dividend_yield=dividend_yield)
                    for quote in snapshot["contracts"]:
                        quote["expires_at"]=quote["last_trade_at"]="9990-01-01T00:00:00Z"
                body=json.dumps({"dataset":dataset,"at":iso(START),"quantity":1,"policy":{"max_dte":10000000}})
                status,data=self.request("/api/analyze","POST",body,{"Content-Type":"application/json"})
                self.assertEqual(status,400)
                self.assertIn("outside the pricing model's range",data["error"])


class ServeCommandTests(unittest.TestCase):
    def serve(self,port):
        environment={key:value for key,value in os.environ.items() if key not in ("PORT","PORTLESS_URL")}
        return subprocess.run([sys.executable,"-m","options_lab","serve","--port",str(port)],capture_output=True,text=True,timeout=30,check=False,env=environment)

    def test_unusable_port_is_a_one_line_error(self):
        with socket.create_server(("127.0.0.1",0)) as busy:
            for port,reason in ((busy.getsockname()[1],"in use"),(80,"between 1024 and 65535"),(70000,"between 1024 and 65535")):
                with self.subTest(port=port):
                    result=self.serve(port)
                    self.assertEqual(result.returncode,2)
                    self.assertIn(reason,result.stderr)
                    self.assertNotIn("Traceback",result.stderr)

    def test_a_failure_while_running_keeps_its_traceback(self):
        with patch("sys.argv",["options_lab","serve","--port","8792"]),patch("options_lab.server.open_server"),patch("options_lab.server.serve",side_effect=OSError("lost")):
            with self.assertRaisesRegex(OSError,"lost"):
                options_lab_main()


if __name__ == "__main__":
    unittest.main()
