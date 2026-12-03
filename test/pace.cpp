// pace.cpp — C++ side of test/golden/pace.json, and addressed replies.
#include "../basecamp/logos_sync.hpp"
#include <cassert>
#include <cstdio>
#include <fstream>
#include <set>
using namespace logos_sync;

// Apps hold a Pacer and a Recent inside structs that are value-initialised with
// `static const S k{};`. Clang refuses that when the default constructor is explicit.
struct HolderForClang { logos_sync::catchup::Pacer p; logos_sync::catchup::Recent r; };
static const HolderForClang kHolderForClang{};

int main() {
    std::ifstream f("test/golden/pace.json");
    json v = json::parse(f);
    size_t r = 0;
    catchup::Pacer p({}, [&] { auto& a = v["rnd"]; return a[r++ % a.size()].get<double>(); });
    json got = json::array();
    for (auto& o : v["ops"]) {
        std::string op = o[0];
        if (op == "reset") p.reset(o[1]);
        else if (op == "changed") p.changed(o[1]);
        else if (op == "same") p.heardSame();
        else if (op == "diff") p.heardDifferent(json{{"t", "fp"}, {"from", o[2]}, {"fps", o[3]}}, o[1]);
        else got.push_back(p.due(o[1], op == "dueEmpty"));
    }
    if (got != v["expect"]) { printf("got %s\nexp %s\n", got.dump().c_str(), v["expect"].dump().c_str()); return 1; }
    printf("pacer golden vector: %zu due() results\n", got.size());

    Event e; e.id = "a";
    std::vector<Event> mine{e};
    json root = catchup::buildInitial({}, "A");
    assert(catchup::isRoot(root));
    auto s = catchup::respond(mine, root, "B");
    assert(s.replies.size() == 1 && s.replies[0]["to"] == "A" && !catchup::isRoot(s.replies[0]));
    assert(catchup::respond({}, s.replies[0], "C").replies.empty());       // not for C
    auto n = catchup::respond({}, s.replies[0], "A");
    assert(n.replies.size() == 1 && n.replies[0]["t"] == "need" && n.replies[0]["to"] == "B");
    assert(catchup::respond(mine, n.replies[0], "B").serve.size() == 1);
    assert(catchup::respond(mine, n.replies[0], "C").serve.empty());
    assert(catchup::respond(mine, json{{"t", "need"}, {"ids", {"a"}}, {"to", 4}}, "B").serve.empty());

    catchup::Recent rec;
    assert(rec.fresh("x", 0) && !rec.fresh("x", 9999) && rec.fresh("x", 10000));
    printf("addressed replies: only the asker and the answerer react\npace: ALL PASS\n");
    return 0;
}
